import { Router } from 'express';
import { calendarSync, normalizeCalendarUrl, urlHint } from '../calendars.js';
import { badRequest, notFound, optionalColor, parseId, requiredTitle } from '../validate.js';

/** The secret address never leaves the server: the client only sees its host. */
const toClient = ({ url, user_id: _user, ...c }) => ({ ...c, enabled: Boolean(c.enabled), host: urlHint(url) });

/** External calendars (secret iCal addresses) and their occurrences, read-only. */
export function calendarRoutes(db, { fetchImpl } = {}) {
  const router = Router();
  const sync = calendarSync(db, { fetchImpl });
  const list = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM calendar_events e WHERE e.calendar_id = c.id) AS event_count
    FROM calendars c WHERE c.user_id = ? ORDER BY c.id`);
  const get = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM calendar_events e WHERE e.calendar_id = c.id) AS event_count
    FROM calendars c WHERE c.id = ? AND c.user_id = ?`);
  const findOwned = (req) => {
    const calendar = get.get(parseId(req.params.id), req.user.id);
    if (!calendar) throw notFound('Agenda introuvable.');
    return calendar;
  };
  const reload = (calendar) => toClient(get.get(calendar.id, calendar.user_id));

  router.get('/', (req, res) => res.json(list.all(req.user.id).map(toClient)));

  /** Occurrences of the enabled calendars, all stored days (a month back, six months ahead). */
  router.get('/events', (req, res) => {
    res.json(db.prepare(`
      SELECT e.id, e.calendar_id, c.name AS calendar_name, c.color, e.title, e.location, e.all_day, e.start_at, e.end_at
      FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
      WHERE c.user_id = ? AND c.enabled = 1 ORDER BY e.start_at, e.id`).all(req.user.id)
      .map((e) => ({ ...e, all_day: Boolean(e.all_day) })));
  });

  router.post('/', async (req, res) => {
    const body = req.body ?? {};
    const url = normalizeCalendarUrl(body.url);
    const name = requiredTitle(body.name || 'Google Agenda', 'name', 100);
    const color = optionalColor(body, 'color') ?? '#0ea5e9';
    if (db.prepare('SELECT 1 FROM calendars WHERE user_id = ? AND url = ?').get(req.user.id, url)) {
      throw badRequest('Cet agenda est déjà ajouté.');
    }
    const { lastInsertRowid } = db.prepare('INSERT INTO calendars (user_id, name, color, url) VALUES (?, ?, ?, ?)')
      .run(req.user.id, name, color, url);
    const calendar = get.get(lastInsertRowid, req.user.id);
    await sync.syncOne(calendar);
    res.status(201).json(reload(calendar));
  });

  router.patch('/:id', async (req, res) => {
    const calendar = findOwned(req);
    const body = req.body ?? {};
    const name = 'name' in body ? requiredTitle(body.name, 'name', 100) : calendar.name;
    const color = optionalColor(body, 'color') ?? calendar.color;
    if ('enabled' in body && typeof body.enabled !== 'boolean') throw badRequest('« enabled » doit être un booléen.');
    const enabled = 'enabled' in body ? Number(body.enabled) : calendar.enabled;
    const url = body.url ? normalizeCalendarUrl(body.url) : calendar.url;
    db.prepare('UPDATE calendars SET name = ?, color = ?, enabled = ?, url = ? WHERE id = ?').run(name, color, enabled, url, calendar.id);
    if (url !== calendar.url) {
      db.prepare('DELETE FROM calendar_events WHERE calendar_id = ?').run(calendar.id);
      await sync.syncOne({ ...calendar, url });
    }
    res.json(reload(calendar));
  });

  router.post('/:id/sync', async (req, res) => {
    const calendar = findOwned(req);
    await sync.syncOne(calendar);
    res.json(reload(calendar));
  });

  router.delete('/:id', (req, res) => {
    const calendar = findOwned(req);
    db.prepare('DELETE FROM calendars WHERE id = ?').run(calendar.id);
    res.status(204).end();
  });

  return router;
}
