import fs from 'node:fs';
import { Router } from 'express';
import { cleanFileName, contentDisposition, detectMime, servedAs } from '../attachments.js';
import { uniqueNames, writeZip } from '../zip.js';
import { badRequest, notFound, parseId, requiredTitle } from '../validate.js';

const KINDS = ['image', 'pdf', 'doc', 'other'];

/** Headers for a stored file: safe types inline in a locked-down document, the rest as downloads. */
function sendFile(res, store, a, { download = false } = {}) {
  const { type, inline } = servedAs(a.mime);
  const show = inline && !download;
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', contentDisposition(a.name, show));
  // Chrome's PDF viewer stays blank under a restrictive CSP; PDFs are rendered by the browser's own
  // sandboxed viewer, so they get none. Everything else is locked down and sandboxed.
  if (a.mime === 'application/pdf' && show) res.removeHeader('Content-Security-Policy');
  else res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(store.filePath(a), { headers: { 'Content-Type': type } }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Fichier introuvable sur le disque.' });
  });
}

/** Signed links work without a session (Android app, opening a PDF in an external viewer). */
export function publicFileRoutes(db, store) {
  const router = Router();
  router.get('/:id/:exp/:sig/:name', (req, res) => {
    const id = parseId(req.params.id);
    if (!store.verify(id, req.params.exp, req.params.sig)) throw notFound('Lien expiré ou invalide.');
    const a = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
    if (!a) throw notFound('Pièce jointe introuvable.');
    sendFile(res, store, a, { download: req.query.download === '1' });
  });
  return router;
}

export function attachmentRoutes(db, store) {
  const router = Router();
  const getStmt = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?');
  const tasksOf = db.prepare(`
    SELECT t.id, t.title, t.project_id, t.done FROM task_attachments ta JOIN tasks t ON t.id = ta.task_id
    WHERE ta.attachment_id = ? ORDER BY ta.created_at`);
  const link = db.prepare('INSERT OR IGNORE INTO task_attachments (task_id, attachment_id) VALUES (?, ?)');

  const serialize = (a) => ({
    id: a.id, name: a.name, mime: a.mime, kind: a.kind, size: a.size, width: a.width, height: a.height,
    has_thumb: Boolean(a.has_thumb), created_at: a.created_at, sha256: a.sha256 ?? null,
    tasks: tasksOf.all(a.id).map((t) => ({ ...t, done: Boolean(t.done) })),
  });

  const findOwned = (req) => {
    const a = getStmt.get(parseId(req.params.id), req.user.id);
    if (!a) throw notFound('Pièce jointe introuvable.');
    return a;
  };
  const ownedTask = (req, id) => {
    const task = db.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?').get(Number(id), req.user.id);
    if (!task) throw badRequest('Tâche inconnue.');
    return task;
  };

  /**
   * Library. Filters: q (file name or linked task title), kind (image|pdf|doc|other),
   * task_id, project_id ('none' = linked to tasks without project), client_id, unlinked=1.
   */
  router.get('/', (req, res) => {
    const where = ['a.user_id = @user'];
    const params = { user: req.user.id };
    const q = req.query;
    if (KINDS.includes(q.kind)) {
      where.push('a.kind = @kind');
      params.kind = q.kind;
    }
    const linked = (cond) => `EXISTS (SELECT 1 FROM task_attachments ta JOIN tasks t ON t.id = ta.task_id
      LEFT JOIN projects p ON p.id = t.project_id WHERE ta.attachment_id = a.id AND ${cond})`;
    if (q.duplicates === '1') {
      where.push(`a.sha256 IS NOT NULL AND EXISTS (SELECT 1 FROM attachments b
        WHERE b.user_id = a.user_id AND b.sha256 = a.sha256 AND b.id != a.id)`);
    }
    if (q.unlinked === '1') where.push('NOT EXISTS (SELECT 1 FROM task_attachments ta WHERE ta.attachment_id = a.id)');
    if (q.task_id !== undefined) {
      where.push(linked('t.id = @task'));
      params.task = Number(q.task_id);
    }
    if (q.project_id !== undefined) {
      if (q.project_id === 'none') where.push(linked('t.project_id IS NULL'));
      else {
        where.push(linked('t.project_id = @project'));
        params.project = Number(q.project_id);
      }
    }
    if (q.client_id !== undefined) {
      if (q.client_id === 'none') where.push(linked('p.id IS NOT NULL AND p.client_id IS NULL'));
      else {
        where.push(linked('p.client_id = @client'));
        params.client = Number(q.client_id);
      }
    }
    const words = typeof q.q === 'string' ? q.q.trim().split(/\s+/).filter(Boolean).slice(0, 8) : [];
    words.forEach((w, i) => {
      where.push(`(a.name LIKE @w${i} ESCAPE '\\' OR ${linked(`t.title LIKE @w${i} ESCAPE '\\'`)})`);
      params[`w${i}`] = `%${w.replace(/[\\%_]/g, '\\$&')}%`;
    });
    const order = { name: 'a.name COLLATE NOCASE', size: 'a.size DESC', oldest: 'a.created_at' }[q.sort] ?? 'a.created_at DESC';
    // Duplicates are listed group by group, the copy that would be kept first.
    const groupFirst = q.duplicates === '1' ? 'a.sha256, a.created_at, a.id' : null;
    const rows = db.prepare(`SELECT a.* FROM attachments a WHERE ${where.join(' AND ')}
      ORDER BY ${groupFirst ?? `${order}, a.id DESC`}`).all(params);
    res.json(rows.map(serialize));
  });

  /** Counts per kind, unlinked count and total size, for the library header and Settings. */
  router.get('/stats', (req, res) => {
    const rows = db.prepare('SELECT kind, COUNT(*) AS n, SUM(size) AS bytes FROM attachments WHERE user_id = ? GROUP BY kind').all(req.user.id);
    const unlinked = db.prepare(`SELECT COUNT(*) AS n FROM attachments a WHERE user_id = ?
      AND NOT EXISTS (SELECT 1 FROM task_attachments ta WHERE ta.attachment_id = a.id)`).get(req.user.id).n;
    const kinds = Object.fromEntries(KINDS.map((k) => [k, 0]));
    let count = 0;
    let bytes = 0;
    for (const r of rows) {
      kinds[r.kind] = r.n;
      count += r.n;
      bytes += r.bytes;
    }
    const duplicates = db.prepare(`SELECT COUNT(*) - COUNT(DISTINCT sha256) AS n FROM attachments
      WHERE user_id = ? AND sha256 IS NOT NULL`).get(req.user.id).n;
    res.json({ count, bytes, kinds, unlinked, duplicates, max_bytes: store.maxBytes });
  });

  /**
   * Upload: the body is the raw file. Headers: Content-Type (file type) and X-Filename (URI-encoded name).
   * The custom header also blocks cross-site form posts. ?task_id= links the new file to a task.
   */
  router.post('/', async (req, res) => {
    const rawName = req.headers['x-filename'];
    if (!rawName) throw badRequest('En-tête X-Filename manquant.');
    let name;
    try {
      name = cleanFileName(decodeURIComponent(String(rawName)));
    } catch {
      throw badRequest('Nom de fichier invalide.');
    }
    const task = req.query.task_id !== undefined ? ownedTask(req, req.query.task_id) : null;
    const mime = detectMime(name, req.headers['content-type']);
    const received = await store.receive(req);
    const { key, size } = received;
    const { sha256 } = received;
    const id = await store.register({ userId: req.user.id, name, mime, key, size, sha256, taskId: task?.id ?? null });
    res.status(201).json(serialize(getStmt.get(id, req.user.id)));
  });


  /** Ids from a body or query list, restricted to the user's own attachments. */
  const ownedIds = (raw, userId) => {
    const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
    const ids = [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw badRequest('Aucune pièce jointe sélectionnée.');
    if (ids.length > 1000) throw badRequest('1000 pièces jointes au plus à la fois.');
    const rows = db.prepare(`SELECT * FROM attachments WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`).all(userId, ...ids);
    if (rows.length !== ids.length) throw notFound('Pièce jointe introuvable.');
    return rows;
  };

  /**
   * Actions on several files: { action, ids, task_id }.
   * - delete: deletes the files;
   * - link: links them to task_id;
   * - unlink: removes them from task_id, or from every task when task_id is absent;
   * - merge: duplicates (same content) among ids, or among all files when ids is absent, become one file:
   *   the oldest copy is kept and gets every task link of the others, which are deleted.
   * Answers { count } (files changed or deleted).
   */
  router.post('/bulk', (req, res) => {
    const body = req.body ?? {};
    const userId = req.user.id;
    if (body.action === 'merge') {
      const rows = body.ids ? ownedIds(body.ids, userId)
        : db.prepare('SELECT * FROM attachments WHERE user_id = ? AND sha256 IS NOT NULL').all(userId);
      const groups = new Map();
      for (const a of rows.filter((r) => r.sha256)) groups.set(a.sha256, [...(groups.get(a.sha256) ?? []), a]);
      const removed = [];
      db.transaction(() => {
        for (const group of groups.values()) {
          if (group.length < 2) continue;
          group.sort((x, y) => x.created_at.localeCompare(y.created_at) || x.id - y.id);
          const [keep, ...others] = group;
          for (const o of others) {
            db.prepare(`INSERT OR IGNORE INTO task_attachments (task_id, attachment_id, created_at)
              SELECT task_id, ?, created_at FROM task_attachments WHERE attachment_id = ?`).run(keep.id, o.id);
            db.prepare('DELETE FROM attachments WHERE id = ?').run(o.id);
            removed.push(o);
          }
        }
      })();
      removed.forEach((a) => store.remove(a));
      return res.json({ count: removed.length });
    }
    const rows = ownedIds(body.ids, userId);
    if (body.action === 'delete') {
      db.transaction(() => rows.forEach((a) => db.prepare('DELETE FROM attachments WHERE id = ?').run(a.id)))();
      rows.forEach((a) => store.remove(a));
    } else if (body.action === 'link') {
      const task = ownedTask(req, body.task_id);
      db.transaction(() => rows.forEach((a) => link.run(task.id, a.id)))();
    } else if (body.action === 'unlink') {
      const del = body.task_id != null
        ? db.prepare('DELETE FROM task_attachments WHERE attachment_id = ? AND task_id = ?')
        : db.prepare('DELETE FROM task_attachments WHERE attachment_id = ?');
      db.transaction(() => rows.forEach((a) => (body.task_id != null ? del.run(a.id, Number(body.task_id)) : del.run(a.id))))();
    } else throw badRequest('Action inconnue (delete, link, unlink ou merge).');
    res.json({ count: rows.length });
  });

  /** Several files in one zip (stored, names made unique): GET /zip?ids=1,2,3 */
  router.get('/zip', async (req, res) => {
    const rows = ownedIds(req.query.ids, req.user.id);
    if (rows.reduce((n, a) => n + a.size, 0) > 2 * 1024 ** 3) throw badRequest('Sélection trop volumineuse pour un zip (2 Go max).');
    const names = uniqueNames(rows.map((a) => a.name));
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', contentDisposition(`pieces-jointes-${stamp}.zip`, false));
    res.setHeader('Cache-Control', 'no-store');
    await writeZip(res, rows.map((a, i) => ({ name: names[i], path: store.filePath(a), date: new Date(a.created_at) })));
    res.end();
  });

  router.get('/:id', (req, res) => res.json(serialize(findOwned(req))));

  router.patch('/:id', (req, res) => {
    const a = findOwned(req);
    const name = cleanFileName(requiredTitle(req.body?.name, 'name', 200));
    db.prepare('UPDATE attachments SET name = ? WHERE id = ?').run(name, a.id);
    res.json(serialize(getStmt.get(a.id, req.user.id)));
  });

  router.delete('/:id', (req, res) => {
    const a = findOwned(req);
    db.prepare('DELETE FROM attachments WHERE id = ?').run(a.id);
    store.remove(a);
    res.status(204).end();
  });

  router.get('/:id/file', (req, res) => sendFile(res, store, findOwned(req), { download: req.query.download === '1' }));

  router.get('/:id/thumb', (req, res) => {
    const a = findOwned(req);
    if (!a.has_thumb || !fs.existsSync(store.thumbPath(a))) throw notFound('Pas de vignette.');
    res.setHeader('Cache-Control', 'private, max-age=604800');
    res.type('image/webp').sendFile(store.thumbPath(a));
  });

  /** A signed URL valid 10 minutes, usable without the session cookie. */
  router.get('/:id/link', (req, res) => {
    const a = findOwned(req);
    res.json({ url: store.signedPath(a), expires_in: 600 });
  });

  router.put('/:id/tasks/:taskId', (req, res) => {
    const a = findOwned(req);
    link.run(ownedTask(req, req.params.taskId).id, a.id);
    res.json(serialize(a));
  });

  router.delete('/:id/tasks/:taskId', (req, res) => {
    const a = findOwned(req);
    db.prepare('DELETE FROM task_attachments WHERE attachment_id = ? AND task_id = ?').run(a.id, Number(req.params.taskId));
    res.json(serialize(a));
  });

  return router;
}
