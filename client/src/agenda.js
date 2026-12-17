import { dayKey } from './dates.js';

/** External calendar occurrences (read-only rendez-vous) placed on local days. */

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Local Date of an all-day key 'YYYY-MM-DD'. */
const fromKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Local day keys an occurrence covers (all-day: end exclusive; timed: each day it overlaps). */
export function eventDays(event) {
  let start;
  let last;
  if (event.all_day) {
    start = fromKey(event.start_at);
    last = fromKey(event.end_at);
    last.setDate(last.getDate() - 1);
  } else {
    start = new Date(event.start_at);
    last = new Date(Math.max(new Date(event.end_at) - 1, start));
  }
  const keys = [];
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let i = 0; i < 62 && dayKey(d) <= dayKey(last); i++) {
    keys.push(dayKey(d));
    d.setDate(d.getDate() + 1);
  }
  return keys.length ? keys : [dayKey(start)];
}

/** Time label of an occurrence on a given day: « Journée », « 14:30 – 15:00 », « jusqu’à 10:00 »… */
export function eventTime(event, key) {
  if (event.all_day) return 'Journée';
  const start = new Date(event.start_at);
  const end = new Date(event.end_at);
  const startsToday = dayKey(start) === key;
  const endsToday = dayKey(new Date(end - 1)) === key;
  if (startsToday && endsToday) return +end === +start ? time.format(start) : `${time.format(start)} – ${time.format(end)}`;
  if (startsToday) return `dès ${time.format(start)}`;
  if (endsToday) return `jusqu’à ${time.format(end)}`;
  return 'Journée';
}

/** Occurrences grouped by local day key: all-day first, then by start time. */
export function eventsByDay(events) {
  const byDay = {};
  for (const e of events) for (const key of eventDays(e)) (byDay[key] ??= []).push(e);
  for (const list of Object.values(byDay)) {
    list.sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.start_at.localeCompare(b.start_at) || a.id - b.id);
  }
  return byDay;
}
