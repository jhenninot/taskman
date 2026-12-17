import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKey, dueOnDay } from '../client/src/dates.js';

test('dayKey: date locale au format AAAA-MM-JJ', () => {
  assert.equal(dayKey(new Date(2026, 11, 5, 23, 30)), '2026-12-05');
});

test('dueOnDay: garde l’heure de l’échéance actuelle', () => {
  const due = new Date(dueOnDay(new Date(2026, 11, 18, 14, 30).toISOString(), '2026-12-21'));
  assert.deepEqual([due.getFullYear(), due.getMonth(), due.getDate(), due.getHours(), due.getMinutes()], [2026, 11, 21, 14, 30]);
});

test('dueOnDay: 09:00 pour une tâche sans échéance', () => {
  const due = new Date(dueOnDay(null, '2027-01-04'));
  assert.deepEqual([due.getFullYear(), due.getMonth(), due.getDate(), due.getHours(), due.getMinutes()], [2027, 0, 4, 9, 0]);
});
