const pad = (n) => String(n).padStart(2, '0');

/** ISO string -> value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value) {
  return value ? new Date(value).toISOString() : null;
}

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function dayDiff(iso, now = new Date()) {
  return Math.round((startOfDay(new Date(iso)) - startOfDay(now)) / 86400_000);
}

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

export function formatDue(iso, now = new Date()) {
  const d = new Date(iso);
  const diff = dayDiff(iso, now);
  const t = time.format(d);
  if (diff === 0) return `Aujourd’hui ${t}`;
  if (diff === 1) return `Demain ${t}`;
  if (diff === -1) return `Hier ${t}`;
  return `${day.format(d)} ${t}`;
}

export const REMINDER_CHOICES = [
  { value: null, label: 'Aucun rappel' },
  { value: 0, label: 'À l’échéance' },
  { value: 15, label: '15 min avant' },
  { value: 30, label: '30 min avant' },
  { value: 60, label: '1 h avant' },
  { value: 120, label: '2 h avant' },
  { value: 1440, label: '1 jour avant' },
];

/** 'YYYY-MM-DD' of a date, in local time. */
export function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * New due date (ISO) when a task is dropped on a calendar day: the day changes, the time of the current
 * due date is kept (09:00 when the task had none).
 */
export function dueOnDay(currentIso, key) {
  const [y, m, d] = key.split('-').map(Number);
  const cur = currentIso ? new Date(currentIso) : null;
  return new Date(y, m - 1, d, cur ? cur.getHours() : 9, cur ? cur.getMinutes() : 0).toISOString();
}
