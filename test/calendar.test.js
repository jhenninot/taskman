import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containsToday, dayItems, mondayOf, periodDays, periodLabel, shiftAnchor } from '../client/src/calendar.js';
import { dayKey } from '../client/src/dates.js';

const keys = (days) => days.map(dayKey);
const thu = new Date(2026, 11, 17, 15, 30); // jeudi 17 déc. 2026

test('mondayOf renvoie le lundi de la semaine (dimanche compris)', () => {
  assert.equal(dayKey(mondayOf(thu)), '2026-12-14');
  assert.equal(dayKey(mondayOf(new Date(2026, 11, 20))), '2026-12-14');
  assert.equal(dayKey(mondayOf(new Date(2026, 11, 21))), '2026-12-21');
});

test('periodDays : semaine, 7 jours glissants, mois en semaines entières', () => {
  assert.deepEqual(keys(periodDays('week', thu)), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  const days = keys(periodDays('days', thu));
  assert.equal(days[0], '2026-12-17');
  assert.equal(days[6], '2026-12-23');
  const month = keys(periodDays('month', thu));
  assert.equal(month.length, 35);
  assert.equal(month[0], '2026-11-30');
  assert.equal(month[34], '2027-01-03');
  // février 2027 : commence un lundi, finit un dimanche → 4 semaines
  assert.equal(periodDays('month', new Date(2027, 1, 10)).length, 28);
});

test('shiftAnchor avance d’une semaine ou d’un mois', () => {
  assert.equal(dayKey(shiftAnchor('week', thu, 1)), '2026-12-24');
  assert.equal(dayKey(shiftAnchor('days', thu, -1)), '2026-12-10');
  assert.equal(dayKey(shiftAnchor('month', new Date(2027, 0, 31), 1)), '2027-02-01');
});

test('containsToday et periodLabel', () => {
  assert.equal(containsToday('week', thu, thu), true);
  assert.equal(containsToday('week', new Date(2026, 11, 24), thu), false);
  assert.equal(containsToday('month', new Date(2026, 11, 1), thu), true);
  assert.equal(periodLabel('month', thu, thu), 'Décembre 2026');
  assert.equal(periodLabel('week', thu, thu), '14 – 20 déc.');
  assert.equal(periodLabel('week', new Date(2026, 11, 30), thu), '28 déc. – 3 janv. 2027');
});

test('dayItems mélange rdv et tâches par heure', () => {
  const events = [
    { id: 1, all_day: false, start_at: new Date(2026, 11, 17, 14).toISOString() },
    { id: 2, all_day: true, start_at: '2026-12-17' },
  ];
  const tasks = [{ id: 7, reminder_hour: 10 }, { id: 8, reminder_hour: null }];
  assert.deepEqual(dayItems('2026-12-17', events, tasks).map((i) => i.key), ['e2', 't7', 'e1', 't8']);
});
