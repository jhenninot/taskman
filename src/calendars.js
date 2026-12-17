import ICAL from 'ical.js';
import { badRequest } from './validate.js';

/** Occurrences kept around today: a month back, six months ahead. */
export const PAST_DAYS = 31;
export const FUTURE_DAYS = 183;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EVENTS = 5000;
const MAX_OCCURRENCES_PER_EVENT = 1000;

/** Validates a secret iCal address (webcal:// is accepted and read over https). */
export function normalizeCalendarUrl(value) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest('L’adresse iCal est obligatoire.');
  let raw = value.trim();
  if (/^webcals?:\/\//i.test(raw)) raw = raw.replace(/^webcals?:/i, 'https:');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest('Adresse iCal invalide : collez l’adresse complète, par ex. https://calendar.google.com/…/basic.ics');
  }
  if (!['https:', 'http:'].includes(url.protocol) || raw.length > 2000) throw badRequest('L’adresse iCal doit commencer par https://');
  return url.toString();
}

/** What the client may see of a secret address: its host only. */
export const urlHint = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

const pad = (n) => String(n).padStart(2, '0');
const dateKey = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;
/** Time zone for floating times and unknown TZIDs (Taskman works in Paris time). */
export const DEFAULT_TZ = process.env.CALENDAR_TZ || 'Europe/Paris';

const validZone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Offset (ms) of a time zone at a UTC instant. */
function zoneOffset(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms;
}

/**
 * ISO UTC string of an ICAL.Time. UTC times and zones described in the file (VTIMEZONE) are used
 * as such; a TZID without VTIMEZONE is read as an IANA zone, a floating time in DEFAULT_TZ.
 */
function toIso(t) {
  const tzid = t.zone?.tzid;
  if (tzid === 'UTC' || (tzid && tzid !== 'floating' && ICAL.TimezoneService.has(tzid))) return t.toJSDate().toISOString();
  const tz = t.timezone && validZone(t.timezone) ? t.timezone : DEFAULT_TZ;
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  let ms = wall - zoneOffset(wall, tz);
  ms = wall - zoneOffset(ms, tz); // across a DST change, the offset at the result wins
  return new Date(ms).toISOString();
}

const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Parses an iCalendar text into occurrences between `from` and `to` (Dates), recurring events
 * expanded (RRULE, EXDATE, moved or cancelled occurrences). All-day occurrences keep plain dates
 * (YYYY-MM-DD, end exclusive); timed ones are ISO UTC strings.
 */
export function parseIcs(text, from, to) {
  let root;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new Error('Le fichier reçu n’est pas un agenda iCal valide.');
  }
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    const timezone = new ICAL.Timezone(tz);
    if (!ICAL.TimezoneService.has(timezone.tzid)) ICAL.TimezoneService.register(timezone);
  }

  const vevents = root.getAllSubcomponents('vevent');
  const masters = new Map();
  const exceptions = [];
  for (const ve of vevents) {
    if (ve.hasProperty('recurrence-id')) exceptions.push(ve);
    else masters.set(ve.getFirstPropertyValue('uid') ?? `noid-${masters.size}`, new ICAL.Event(ve));
  }
  const orphans = [];
  for (const ve of exceptions) {
    const master = masters.get(ve.getFirstPropertyValue('uid'));
    if (master) master.relateException(ve);
    else orphans.push(new ICAL.Event(ve));
  }

  const out = [];
  const fromT = ICAL.Time.fromJSDate(from, true);
  const toT = ICAL.Time.fromJSDate(to, true);
  const cancelled = (comp) => String(comp.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';

  const push = (uid, item, start, end) => {
    if (!start || cancelled(item.component)) return;
    const allDay = start.isDate;
    let finish = end;
    if (!finish || finish.compare(start) < 0) {
      finish = start.clone();
      if (allDay) finish.day += 1;
    }
    if (allDay && finish.compare(start) === 0) finish.day += 1;
    const startAt = allDay ? dateKey(start) : toIso(start);
    const endAt = allDay ? dateKey(finish) : toIso(finish);
    // Keep what overlaps the window.
    if (allDay ? endAt <= dateKey(fromT) || startAt > dateKey(toT) : endAt <= from.toISOString() || startAt > to.toISOString()) return;
    out.push({
      uid: String(uid),
      title: oneLine(item.summary, 300) || '(Sans titre)',
      location: oneLine(item.location, 300),
      all_day: allDay ? 1 : 0,
      start_at: startAt,
      end_at: endAt,
    });
  };

  for (const [uid, event] of masters) {
    if (out.length >= MAX_EVENTS) break;
    if (!event.isRecurring()) {
      push(uid, event, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    let next;
    let n = 0;
    while ((next = it.next()) && n++ < MAX_OCCURRENCES_PER_EVENT * 20) {
      if (next.compare(toT) > 0) break;
      const details = event.getOccurrenceDetails(next);
      // Occurrences that end before the window are skipped by push().
      push(uid, details.item, details.startDate, details.endDate);
      if (out.length >= MAX_EVENTS) break;
    }
  }
  // A moved occurrence whose series is not in the file still shows on its own.
  for (const event of orphans) push(event.uid, event, event.startDate, event.endDate);

  out.sort((a, b) => a.start_at.localeCompare(b.start_at));
  return out;
}

async function readLimited(res) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('Agenda trop volumineux (10 Mo max).');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchIcs(url, fetchImpl = fetch) {
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), redirect: 'follow', headers: { Accept: 'text/calendar' } });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Délai dépassé en lisant l’agenda.' : 'Adresse injoignable.');
  }
  if (res.status === 404 || res.status === 403 || res.status === 401) {
    throw new Error('Adresse refusée par le serveur de l’agenda (adresse secrète réinitialisée ?).');
  }
  if (!res.ok) throw new Error(`Le serveur de l’agenda a répondu ${res.status}.`);
  const text = await readLimited(res);
  if (!text.trimStart().startsWith('BEGIN:VCALENDAR')) throw new Error('Cette adresse ne renvoie pas un agenda iCal (.ics).');
  return text;
}

/** Calendar sync: reads one address, replaces its stored occurrences. Errors are kept on the calendar. */
export function calendarSync(db, { fetchImpl = fetch } = {}) {
  const replace = db.transaction((calendarId, events, now) => {
    db.prepare('DELETE FROM calendar_events WHERE calendar_id = ?').run(calendarId);
    const insert = db.prepare(`INSERT INTO calendar_events (calendar_id, uid, title, location, all_day, start_at, end_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const e of events) insert.run(calendarId, e.uid, e.title, e.location, e.all_day, e.start_at, e.end_at);
    db.prepare('UPDATE calendars SET last_sync_at = ?, last_error = NULL WHERE id = ?').run(now, calendarId);
  });

  async function syncOne(calendar, now = new Date()) {
    const from = new Date(now.getTime() - PAST_DAYS * 86400_000);
    const to = new Date(now.getTime() + FUTURE_DAYS * 86400_000);
    try {
      const events = parseIcs(await fetchIcs(calendar.url, fetchImpl), from, to);
      replace(calendar.id, events, now.toISOString());
      return { ok: true, count: events.length };
    } catch (e) {
      // Old occurrences stay shown until the address works again.
      db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(e.message, calendar.id);
      return { ok: false, error: e.message };
    }
  }

  async function syncAll(now = new Date()) {
    for (const c of db.prepare('SELECT * FROM calendars WHERE enabled = 1').all()) await syncOne(c, now);
  }

  return { syncOne, syncAll };
}

export function startCalendarLoop(db, { minutes = 15, fetchImpl } = {}) {
  const { syncAll } = calendarSync(db, { fetchImpl });
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await syncAll();
    } catch (err) {
      console.error('[taskman] Erreur de synchronisation des agendas :', err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, minutes * 60_000);
  timer.unref();
  setTimeout(tick, 5_000).unref();
  return () => clearInterval(timer);
}
