import crypto from 'node:crypto';
import { Router } from 'express';
import { HttpError, localDayKey } from './validate.js';

/**
 * Tasks published as an iCal calendar on a secret address, for Outlook (« Calendrier Internet »),
 * Google Agenda or a phone. Read-only: each open task with a due day becomes an all-day event,
 * free (it does not block time), without alarm (Taskman sends its own reminders).
 */

const PRIORITY_LABEL = { low: 'Basse', medium: 'Moyenne', high: 'Haute', urgent: 'Traitement immédiat' };
const IMPORTANCE_LABEL = { minor: 'Mineure', major: 'Majeure', blocking: 'Bloquante' };
const ICAL_PRIORITY = { urgent: 1, high: 3, medium: 5, low: 9 };
/** Overdue tasks older than this are left out (they would only clutter today). */
export const MAX_OVERDUE_DAYS = 90;

/** Text escaping of RFC 5545 (TEXT values). */
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets without cutting a UTF-8 character. */
export function foldLine(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
/** Notes (sanitized HTML) as plain text for the event description. */
export function notesToText(html, max = 1500) {
  const text = String(html ?? '')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|blockquote|pre|div)>/gi, '\n')
    .replace(/<img[^>]*>/gi, '[image]')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e) => ENTITIES[e])
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const compactDay = (day) => day.replace(/-/g, '');
const nextDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return localDayKey(new Date(y, m - 1, d + 1));
};
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const frenchDay = (day) => day.split('-').reverse().join('/');

/**
 * Builds the .ics of a user's tasks.
 * tasks: rows with title, notes, due_at (AAAA-MM-JJ), reminder_hour, priority, importance, link,
 * updated_at, project_name, client_name. Overdue tasks are shown on today, flagged « en retard ».
 */
export function buildTaskCalendar(tasks, { baseUrl = '', now = new Date(), name = 'Taskman' } = {}) {
  const today = localDayKey(now);
  const oldest = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - MAX_OVERDUE_DAYS));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Taskman//Taches//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`,
    'X-WR-CALDESC:Tâches Taskman avec une échéance',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const t of tasks) {
    if (!t.due_at || t.due_at < oldest) continue;
    const late = t.due_at < today;
    const day = late ? today : t.due_at;
    const flags = [t.priority === 'urgent' ? '⚡' : t.priority === 'high' ? '❗' : '', late ? '⚠' : ''].filter(Boolean).join('');
    const summary = `☐ ${flags ? `${flags} ` : ''}${t.title}${t.project_name ? ` · ${t.project_name}` : ''}`;
    const desc = [
      late ? `En retard : échéance du ${frenchDay(t.due_at)}` : '',
      [t.client_name, t.project_name].filter(Boolean).join(' › '),
      `Priorité : ${PRIORITY_LABEL[t.priority] ?? PRIORITY_LABEL.medium}`
        + (IMPORTANCE_LABEL[t.importance] ? ` · Importance : ${IMPORTANCE_LABEL[t.importance]}` : ''),
      !late && t.reminder_hour != null ? `Rappel à ${t.reminder_hour} h` : '',
      t.link ? `Lien : ${t.link}` : '',
      baseUrl ? `Ouvrir dans Taskman : ${baseUrl}/?task=${t.id}` : '',
      notesToText(t.notes) ? `\n${notesToText(t.notes)}` : '',
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:task-${t.id}@taskman`,
      `DTSTAMP:${stamp(now)}`,
      `LAST-MODIFIED:${stamp(t.updated_at ?? now)}`,
      `DTSTART;VALUE=DATE:${compactDay(day)}`,
      `DTEND;VALUE=DATE:${compactDay(nextDay(day))}`,
      `SUMMARY:${esc(summary)}`,
      `DESCRIPTION:${esc(desc)}`,
      ...(t.project_name ? [`CATEGORIES:${esc(t.project_name)}`] : []),
      ...(baseUrl ? [`URL:${baseUrl}/?task=${t.id}`] : []),
      `PRIORITY:${ICAL_PRIORITY[t.priority] ?? 5}`,
      'TRANSP:TRANSPARENT',
      'X-MICROSOFT-CDO-BUSYSTATUS:FREE',
      'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

const TOKEN_RE = /^tf_[A-Za-z0-9_-]{43}$/;

export function taskFeedStore(db) {
  return {
    get: (userId) => db.prepare('SELECT token, created_at, last_used_at FROM task_feeds WHERE user_id = ?').get(userId),
    /** Creates the address, or replaces it (the old one stops working). */
    renew(userId) {
      const token = `tf_${crypto.randomBytes(32).toString('base64url')}`;
      db.prepare(`INSERT INTO task_feeds (user_id, token) VALUES (?, ?)
        ON CONFLICT(user_id) DO UPDATE SET token = excluded.token,
          created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), last_used_at = NULL`).run(userId, token);
      return token;
    },
    remove: (userId) => db.prepare('DELETE FROM task_feeds WHERE user_id = ?').run(userId).changes > 0,
    userOf(token) {
      if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
      const row = db.prepare('SELECT user_id FROM task_feeds WHERE token = ?').get(token);
      if (!row) return null;
      db.prepare('UPDATE task_feeds SET last_used_at = ? WHERE user_id = ?').run(new Date().toISOString(), row.user_id);
      return row.user_id;
    },
  };
}

const origin = (req) => `${req.protocol}://${req.get('host')}`;

/** /api/task-feed: the user's address (shown in Réglages), create/renew, delete. */
export function taskFeedRoutes(db) {
  const router = Router();
  const feeds = taskFeedStore(db);
  const view = (req, row) => (row
    ? { url: `${origin(req)}/ical/${row.token}.ics`, created_at: row.created_at, last_used_at: row.last_used_at }
    : { url: null });
  router.get('/', (req, res) => res.json(view(req, feeds.get(req.user.id))));
  router.post('/', (req, res) => {
    if (req.authToken) throw new HttpError(403, 'Adresse à créer depuis une session ouverte dans l\'appli.');
    feeds.renew(req.user.id);
    res.status(201).json(view(req, feeds.get(req.user.id)));
  });
  router.delete('/', (req, res) => {
    feeds.remove(req.user.id);
    res.status(204).end();
  });
  return router;
}

/** Public /ical/<token>.ics: the secret address is the only credential. */
export function publicTaskFeedRoutes(db, { now = () => new Date() } = {}) {
  const router = Router();
  const feeds = taskFeedStore(db);
  const openTasks = db.prepare(`
    SELECT t.id, t.title, t.notes, t.due_at, t.reminder_hour, t.priority, t.importance, t.link, t.updated_at,
      p.name AS project_name, c.name AS client_name
    FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN clients c ON c.id = p.client_id
    WHERE t.user_id = ? AND t.done = 0 AND t.due_at IS NOT NULL
    ORDER BY t.due_at, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.id`);
  router.get('/:file', (req, res) => {
    const userId = feeds.userOf(req.params.file.replace(/\.ics$/i, ''));
    if (!userId) return res.status(404).type('text/plain').send('Calendrier introuvable.');
    const ics = buildTaskCalendar(openTasks.all(userId), { baseUrl: origin(req), now: now() });
    res.set('Cache-Control', 'private, max-age=300')
      .set('Content-Disposition', 'inline; filename="taskman.ics"')
      .type('text/calendar; charset=utf-8')
      .send(ics);
  });
  return router;
}
