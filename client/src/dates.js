const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' of a date, in local time. */
export function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local Date (midnight) of a due day 'YYYY-MM-DD'. */
export function parseDay(key) {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const todayKey = (now = new Date()) => dayKey(now);

/** Days from today to the due day (negative when past). */
export function dayDiff(day, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDay(day) - today) / 86400_000);
}

/** A due day is late once it is over (the task is still on time all day long). */
export const isLate = (day, now = new Date()) => Boolean(day) && day.slice(0, 10) < dayKey(now);

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

export function formatDue(day, now = new Date()) {
  const diff = dayDiff(day, now);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Demain';
  if (diff === -1) return 'Hier';
  return dayFmt.format(parseDay(day));
}

/** Reminder hours offered on the due day. */
export const REMINDER_HOURS = [8, 10, 12, 14, 16, 18, 20, 22];
export const DEFAULT_REMINDER_HOUR = 8;
export const REMINDER_CHOICES = [
  { value: null, label: 'Aucun rappel' },
  ...REMINDER_HOURS.map((h) => ({ value: h, label: `${h} h` })),
];
export const formatHour = (h) => `${h} h`;
