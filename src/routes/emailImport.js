import crypto from 'node:crypto';
import express, { Router } from 'express';
import { EmailError, notesFromEmail, originalFilename, parseEmail } from '../email.js';
import { badRequest, notFound } from '../validate.js';

const TTL_MS = 30 * 60_000;
const MAX_PENDING_PER_USER = 10;

/**
 * Email dropped from Outlook (.msg/.eml):
 * - POST /           raw file (X-Filename) → what the email holds, with a token;
 * - POST /:token/attach { task_id, attachments: [index], original } → saves the chosen files on the task.
 * Creating the task itself goes through POST /api/tasks with the returned title and notes.
 * Parsed emails wait in memory for 30 minutes.
 */
export function emailImportRoutes(db, store, { now = () => Date.now() } = {}) {
  const router = Router();
  const pending = new Map(); // token → { userId, mail, raw, name, expires }

  const isLinked = db.prepare('SELECT 1 FROM task_attachments WHERE attachment_id = ?');
  const linkStmt = db.prepare('INSERT OR IGNORE INTO task_attachments (task_id, attachment_id) VALUES (?, ?)');
  const getAttachment = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?');

  /** Body pictures saved for the notes preview but not kept on any task are deleted. */
  const forget = (token) => {
    const p = pending.get(token);
    pending.delete(token);
    for (const id of Object.values(p?.bodyImages ?? {})) {
      const a = getAttachment.get(id, p.userId);
      if (a && !isLinked.get(id)) {
        db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
        store.remove(a);
      }
    }
  };
  const purge = () => {
    for (const [token, p] of pending) if (p.expires < now()) forget(token);
  };

  router.post('/', express.raw({ type: () => true, limit: store.maxBytes }), async (req, res) => {
    let name = '';
    try {
      name = decodeURIComponent(String(req.headers['x-filename'] ?? ''));
    } catch { /* keep no name */ }
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let mail;
    try {
      mail = await parseEmail(raw);
    } catch (err) {
      if (err instanceof EmailError) throw badRequest(err.message);
      throw err;
    }
    purge();
    const mine = [...pending.entries()].filter(([, p]) => p.userId === req.user.id);
    if (mine.length >= MAX_PENDING_PER_USER) forget(mine[0][0]);
    // Pictures shown in the body are saved now, so the notes can show them (index → attachment id).
    const bodyImages = {};
    const imageUrls = {};
    for (const a of mail.attachments) {
      if (!a.inBody || !/^image\/(png|jpe?g|gif|webp|bmp)$/i.test(a.contentType || `image/${a.filename.split('.').pop()}`)) continue;
      try {
        const id = await store.saveBuffer({ userId: req.user.id, buffer: a.content, name: a.filename, mime: a.contentType });
        bodyImages[a.index] = id;
        imageUrls[a.cid] = `/api/attachments/${id}/file`;
      } catch (err) {
        if (!err.status || err.status >= 500) throw err;
      }
    }
    const token = crypto.randomUUID();
    pending.set(token, { userId: req.user.id, mail, raw, name, bodyImages, expires: now() + TTL_MS });
    res.status(201).json({
      token,
      format: mail.format,
      subject: mail.subject,
      from: mail.from,
      to: mail.to,
      cc: mail.cc,
      date: mail.date?.toISOString() ?? null,
      title: (mail.subject || 'Email sans objet').slice(0, 200),
      notes: notesFromEmail(mail, imageUrls),
      original: { name: originalFilename(mail, name), size: raw.length },
      attachments: mail.attachments.map(({ index, filename, contentType, size, inline }) => ({
        index, name: filename, mime: contentType, size, inline, in_notes: index in bodyImages,
      })),
      max_bytes: store.maxBytes,
    });
  });

  router.post('/:token/attach', async (req, res) => {
    purge();
    const p = pending.get(req.params.token);
    if (!p || p.userId !== req.user.id) throw notFound('Email expiré : déposez-le à nouveau.');
    const task = db.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?').get(Number(req.body?.task_id), req.user.id);
    if (!task) throw badRequest('Tâche inconnue.');
    const wanted = req.body?.attachments ?? [];
    if (!Array.isArray(wanted) || wanted.some((i) => !Number.isInteger(i) || !p.mail.attachments[i])) {
      throw badRequest('Pièces jointes invalides.');
    }
    const saved = [];
    const skipped = [];
    const save = async (buffer, name, mime) => {
      try {
        saved.push(await store.saveBuffer({ userId: req.user.id, buffer, name, mime, taskId: task.id }));
      } catch (err) {
        if (!err.status || err.status >= 500) throw err;
        skipped.push({ name, error: err.message });
      }
    };
    if (req.body?.original) await save(p.raw, originalFilename(p.mail, p.name), '');
    for (const i of [...new Set(wanted)]) {
      const a = p.mail.attachments[i];
      if (p.bodyImages[i]) {
        linkStmt.run(task.id, p.bodyImages[i]);
        saved.push(p.bodyImages[i]);
      } else await save(a.content, a.filename, a.contentType);
    }
    // Body pictures still present in the task's notes stay with the task; the others are deleted.
    const notes = db.prepare('SELECT notes FROM tasks WHERE id = ?').get(task.id).notes ?? '';
    let images = 0;
    for (const id of Object.values(p.bodyImages)) {
      if (notes.includes(`/api/attachments/${id}/file"`) && !saved.includes(id)) {
        linkStmt.run(task.id, id);
        images++;
      }
    }
    forget(req.params.token);
    res.json({ task_id: task.id, attachment_ids: saved, images, skipped });
  });

  router.delete('/:token', (req, res) => {
    const p = pending.get(req.params.token);
    if (p && p.userId === req.user.id) forget(req.params.token);
    res.status(204).end();
  });

  return router;
}
