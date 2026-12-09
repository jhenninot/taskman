import { Router } from 'express';
import { badRequest, notFound, optionalColor, optionalString, parseId, requiredTitle } from '../validate.js';

const toClient = (c) => c && { ...c, archived: Boolean(c.archived) };

function optionalBool(body, key) {
  if (!(key in body)) return undefined;
  if (typeof body[key] !== 'boolean') throw badRequest(`« ${key} » doit être un booléen.`);
  return body[key] ? 1 : 0;
}

export function clientRoutes(db) {
  const router = Router();
  const list = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS project_count
    FROM clients c WHERE c.user_id = ? ORDER BY c.archived, c.name COLLATE NOCASE`);
  const get = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS project_count
    FROM clients c WHERE c.id = ? AND c.user_id = ?`);

  const findOwned = (req) => {
    const client = get.get(parseId(req.params.id), req.user.id);
    if (!client) throw notFound('Client introuvable.');
    return client;
  };

  const fields = (body, current = {}) => ({
    name: 'name' in body || !current.name ? requiredTitle(body.name, 'name', 200) : current.name,
    color: optionalColor(body, 'color') ?? current.color ?? '#475569',
    contact: (optionalString(body, 'contact', { max: 200 }) ?? current.contact ?? '').trim(),
    email: (optionalString(body, 'email', { max: 200 }) ?? current.email ?? '').trim(),
    phone: (optionalString(body, 'phone', { max: 50 }) ?? current.phone ?? '').trim(),
    notes: optionalString(body, 'notes', { max: 10_000 }) ?? current.notes ?? '',
    archived: optionalBool(body, 'archived') ?? current.archived ?? 0,
  });

  router.get('/', (req, res) => {
    res.json(list.all(req.user.id).map(toClient));
  });

  router.post('/', (req, res) => {
    const f = fields(req.body ?? {});
    const info = db.prepare(`INSERT INTO clients (user_id, name, color, contact, email, phone, notes, archived)
      VALUES (@user_id, @name, @color, @contact, @email, @phone, @notes, @archived)`).run({ ...f, user_id: req.user.id });
    res.status(201).json(toClient(get.get(info.lastInsertRowid, req.user.id)));
  });

  router.patch('/:id', (req, res) => {
    const client = findOwned(req);
    const f = fields(req.body ?? {}, client);
    db.prepare(`UPDATE clients SET name = @name, color = @color, contact = @contact, email = @email,
      phone = @phone, notes = @notes, archived = @archived WHERE id = @id`).run({ ...f, id: client.id });
    res.json(toClient(get.get(client.id, req.user.id)));
  });

  router.delete('/:id', (req, res) => {
    const client = findOwned(req);
    db.prepare('DELETE FROM clients WHERE id = ?').run(client.id);
    res.status(204).end();
  });

  return router;
}

/** Validates an optional client_id from a request body: undefined (absent), null, or an owned client id. */
export function optionalClientId(db, body, userId) {
  if (!('client_id' in body)) return undefined;
  const v = body.client_id;
  if (v === null || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM clients WHERE id = ? AND user_id = ?').get(id, userId)) {
    throw badRequest('Client inconnu.');
  }
  return id;
}
