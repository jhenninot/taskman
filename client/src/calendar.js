import { dayKey } from './dates.js';

/** Calendar view of the dashboard: periods (week, 7 rolling days, month) and the items of a day. */

export const CALENDAR_MODES = [
  { key: 'week', label: 'Semaine', short: 'Sem.' },
  { key: 'days', label: '7 jours', short: '7 j' },
  { key: 'month', label: 'Mois', short: 'Mois' },
];

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Monday of the week of a date. */
export const mondayOf = (d) => addDays(midnight(d), -((d.getDay() + 6) % 7));

/** Days shown for a mode around an anchor day: Monday→Sunday, anchor + 6 days, or whole weeks covering the month. */
export function periodDays(mode, anchor) {
  if (mode === 'days') return Array.from({ length: 7 }, (_, i) => addDays(midnight(anchor), i));
  if (mode === 'month') {
    const first = mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const count = Math.round((mondayOf(last) - first) / 86400_000) + 7;
    return Array.from({ length: count }, (_, i) => addDays(first, i));
  }
  const monday = mondayOf(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Anchor of the previous (dir = -1) or next (dir = 1) period. */
export function shiftAnchor(mode, anchor, dir) {
  if (mode === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  return addDays(midnight(anchor), 7 * dir);
}

/** Whether the period of the anchor contains today. */
export function containsToday(mode, anchor, now = new Date()) {
  const key = dayKey(now);
  const days = periodDays(mode, anchor);
  if (mode === 'month') return anchor.getFullYear() === now.getFullYear() && anchor.getMonth() === now.getMonth();
  return days.some((d) => dayKey(d) === key);
}

const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const dayMonthFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dayFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' });

/** Title of the period: « décembre 2026 », « 14 – 20 déc. », « 28 déc. – 3 janv. 2027 ». */
export function periodLabel(mode, anchor, now = new Date()) {
  if (mode === 'month') {
    const s = monthFmt.format(anchor);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const days = periodDays(mode, anchor);
  const first = days[0];
  const last = days[days.length - 1];
  const start = first.getMonth() === last.getMonth() ? dayFmt.format(first) : dayMonthFmt.format(first);
  const year = last.getFullYear() !== now.getFullYear() ? ` ${last.getFullYear()}` : '';
  return `${start} – ${dayMonthFmt.format(last)}${year}`;
}

/**
 * Rendez-vous and tasks of a day, mixed by time: all-day rendez-vous first, timed ones at their start,
 * a task at its reminder hour (it has a day, not a time), or after the timed rendez-vous without reminder.
 */
export function dayItems(key, events, tasks) {
  const [y, m, d] = key.split('-').map(Number);
  const evs = events.map((e) => ({ kind: 'event', key: `e${e.id}`, sort: e.all_day ? '' : new Date(e.start_at).toISOString(), e }));
  const tks = tasks.map((t) => ({
    kind: 'task', key: `t${t.id}`, t, sort: t.reminder_hour != null ? new Date(y, m - 1, d, t.reminder_hour).toISOString() : '~',
  }));
  return [...evs, ...tks].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
}
