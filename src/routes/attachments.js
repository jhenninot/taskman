import fs from 'node:fs';
import { Router } from 'express';
import { cleanFileName, contentDisposition, detectMime, servedAs } from '../attachments.js';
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
    has_thumb: Boolean(a.has_thumb), created_at: a.created_at,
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
    const rows = db.prepare(`SELECT a.* FROM attachments a WHERE ${where.join(' AND ')} ORDER BY ${order}, a.id DESC`).all(params);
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
    res.json({ count, bytes, kinds, unlinked, max_bytes: store.maxBytes });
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
    const { key, size } = await store.receive(req);
    const id = await store.register({ userId: req.user.id, name, mime, key, size, taskId: task?.id ?? null });
    res.status(201).json(serialize(getStmt.get(id, req.user.id)));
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
