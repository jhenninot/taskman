import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REMINDER_CHOICES, dayDiff, dayKey, formatDue, isLate, parseDay } from '../client/src/dates.js';

test('dayKey: date locale au format AAAA-MM-JJ', () => {
  assert.equal(dayKey(new Date(2026, 11, 5, 23, 30)), '2026-12-05');
});

test('parseDay, dayDiff, isLate : une échéance est un jour', () => {
  const now = new Date(2026, 11, 17, 21, 0);
  assert.deepEqual(parseDay('2026-12-21'), new Date(2026, 11, 21));
  assert.equal(dayDiff('2026-12-17', now), 0);
  assert.equal(dayDiff('2026-12-18', now), 1);
  assert.equal(dayDiff('2026-12-10', now), -7);
  assert.equal(isLate('2026-12-17', now), false, 'pas en retard le jour même');
  assert.equal(isLate('2026-12-16', now), true);
  assert.equal(isLate(null, now), false);
  assert.equal(formatDue('2026-12-17', now), 'Aujourd’hui');
  assert.equal(formatDue('2026-12-18', now), 'Demain');
});

test('rappel : aucun ou 8 h à 22 h par pas de 2 h', () => {
  assert.deepEqual(REMINDER_CHOICES.map((c) => c.value), [null, 8, 10, 12, 14, 16, 18, 20, 22]);
});
