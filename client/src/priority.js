// Pure data and helpers (also used by the server tests); the icons are in priorityUi.js.
/** Priorities, from the lowest. « urgent » is shown as « Traitement immédiat ». */
export const PRIORITIES = [
  { key: 'low', label: 'Basse', short: 'Basse', color: '#64748b' },
  { key: 'medium', label: 'Moyenne', short: 'Moyenne', color: '#2563eb' },
  { key: 'high', label: 'Haute', short: 'Haute', color: '#ea580c' },
  { key: 'urgent', label: 'Traitement immédiat', short: 'Immédiat', color: '#dc2626' },
];
export const IMPORTANCES = [
  { key: 'none', label: 'Aucune', short: 'Importance', color: '#9ca3af' },
  { key: 'minor', label: 'Mineure', short: 'Mineure', color: '#0891b2' },
  { key: 'major', label: 'Majeure', short: 'Majeure', color: '#d97706' },
  { key: 'blocking', label: 'Bloquante', short: 'Bloquante', color: '#b91c1c' },
];
const byKey = (list) => Object.fromEntries(list.map((x) => [x.key, x]));
const P = byKey(PRIORITIES);
const I = byKey(IMPORTANCES);

export const priorityOf = (t) => P[t?.priority] ?? P.medium;
export const importanceOf = (t) => I[t?.importance] ?? I.none;
export const isUrgent = (t) => t?.priority === 'urgent' && !t.done;

export const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const RANK = PRIORITY_RANK;
/** Sort key: priority first (Traitement immédiat on top), then due date (none last), then creation. */
export function byPriority(a, b) {
  return (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2)
    || (a.due_at ? 0 : 1) - (b.due_at ? 0 : 1)
    || (a.due_at ?? '').localeCompare(b.due_at ?? '')
    || (a.created_at ?? '').localeCompare(b.created_at ?? '');
}

/** List filter: '' keeps every task. */
export function matchesFilter(t, { priority = '', importance = '' } = {}) {
  return (!priority || (t.priority ?? 'medium') === priority) && (!importance || (t.importance ?? 'none') === importance);
}
