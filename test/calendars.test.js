import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCalendarUrl, parseIcs } from '../src/calendars.js';
import { loggedIn, setup } from './helpers.js';

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
X-WR-CALNAME:Perso
BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:dentiste@google.com
DTSTART;TZID=Europe/Paris:20261218T143000
DTEND;TZID=Europe/Paris:20261218T150000
SUMMARY:Dentiste
LOCATION:12 rue de la Paix\\, Lyon
END:VEVENT
BEGIN:VEVENT
UID:vacances@google.com
DTSTART;VALUE=DATE:20261221
DTEND;VALUE=DATE:20261224
SUMMARY:Congés
END:VEVENT
BEGIN:VEVENT
UID:velo@google.com
DTSTART;TZID=Europe/Paris:20261201T080000
DTEND;TZID=Europe/Paris:20261201T100000
RRULE:FREQ=WEEKLY;BYDAY=TU
EXDATE;TZID=Europe/Paris:20261222T080000
SUMMARY:Sortie vélo
END:VEVENT
BEGIN:VEVENT
UID:velo@google.com
RECURRENCE-ID;TZID=Europe/Paris:20261215T080000
DTSTART;TZID=Europe/Paris:20261216T090000
DTEND;TZID=Europe/Paris:20261216T110000
SUMMARY:Sortie vélo (décalée)
END:VEVENT
BEGIN:VEVENT
UID:annule@google.com
DTSTART:20261219T100000Z
DTEND:20261219T110000Z
STATUS:CANCELLED
SUMMARY:Annulé
END:VEVENT
BEGIN:VEVENT
UID:vieux@google.com
DTSTART:20250101T100000Z
DTEND:20250101T110000Z
SUMMARY:Trop ancien
END:VEVENT
END:VCALENDAR
`.replace(/\n/g, '\r\n');

const FROM = new Date('2026-12-10T00:00:00Z');
const TO = new Date('2027-01-06T00:00:00Z');

test('parseIcs : événements simples, journées entières, fuseau Europe/Paris', () => {
  const events = parseIcs(ICS, FROM, TO);
  const dentiste = events.find((e) => e.title === 'Dentiste');
  assert.equal(dentiste.start_at, '2026-12-18T13:30:00.000Z');
  assert.equal(dentiste.end_at, '2026-12-18T14:00:00.000Z');
  assert.equal(dentiste.location, '12 rue de la Paix, Lyon');
  assert.equal(dentiste.all_day, 0);

  const conges = events.find((e) => e.title === 'Congés');
  assert.deepEqual([conges.all_day, conges.start_at, conges.end_at], [1, '2026-12-21', '2026-12-24']);

  assert.ok(!events.some((e) => e.title === 'Annulé'), 'événement annulé ignoré');
  assert.ok(!events.some((e) => e.title === 'Trop ancien'), 'hors fenêtre ignoré');
});

test('parseIcs : récurrence avec date exclue et occurrence déplacée', () => {
  const velo = parseIcs(ICS, FROM, TO).filter((e) => e.title.startsWith('Sortie vélo'));
  assert.deepEqual(velo.map((e) => [e.title, e.start_at]), [
    ['Sortie vélo (décalée)', '2026-12-16T08:00:00.000Z'],
    ['Sortie vélo', '2026-12-29T07:00:00.000Z'],
    ['Sortie vélo', '2027-01-05T07:00:00.000Z'],
  ]);
});

test('normalizeCalendarUrl : https et webcal acceptés, le reste refusé', () => {
  assert.equal(normalizeCalendarUrl(' webcal://example.com/a.ics '), 'https://example.com/a.ics');
  assert.throws(() => normalizeCalendarUrl('ftp://example.com/a.ics'), /https/);
  assert.throws(() => normalizeCalendarUrl('pas une adresse'), /invalide/);
  assert.throws(() => normalizeCalendarUrl(''), /obligatoire/);
});

const SECRET = 'https://calendar.google.com/calendar/ical/moi%40gmail.com/private-abc123/basic.ics';

function fakeFetch(state) {
  return async (url) => {
    state.calls.push(url);
    if (state.fail) return new Response('nope', { status: 404 });
    return new Response(state.body ?? ICS, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
  };
}

test('API agendas : ajout, adresse jamais renvoyée, rendez-vous, erreur gardée, suppression', async () => {
  const state = { calls: [] };
  const { app, db } = setup({ calendarFetch: fakeFetch(state) });
  const agent = await loggedIn(app, db);

  await agent.post('/api/calendars').send({ url: 'ftp://x' }).expect(400);
  const { body: cal } = await agent.post('/api/calendars').send({ name: 'Perso', url: SECRET, color: '#16a34a' }).expect(201);
  assert.equal(state.calls[0], SECRET);
  assert.equal(cal.host, 'calendar.google.com');
  assert.equal(cal.url, undefined);
  assert.ok(cal.last_sync_at);
  assert.ok(cal.event_count > 0);
  await agent.post('/api/calendars').send({ url: SECRET }).expect(400);

  const { body: list } = await agent.get('/api/calendars').expect(200);
  assert.ok(!JSON.stringify(list).includes('private-abc123'));

  const { body: events } = await agent.get('/api/calendars/events').expect(200);
  assert.equal(events.length, cal.event_count);
  assert.ok(events.every((e) => e.calendar_id === cal.id && typeof e.all_day === 'boolean'));

  // A failing address keeps the previous occurrences and shows the error.
  state.fail = true;
  const { body: failed } = await agent.post(`/api/calendars/${cal.id}/sync`).expect(200);
  assert.match(failed.last_error, /refusée/);
  assert.equal(failed.event_count, cal.event_count);

  // Name and colour can be changed afterwards.
  const { body: renamed } = await agent.patch(`/api/calendars/${cal.id}`).send({ name: 'Famille', color: '#E11D48' }).expect(200);
  assert.deepEqual([renamed.name, renamed.color], ['Famille', '#e11d48']);
  assert.equal((await agent.get('/api/calendars/events').expect(200)).body[0].color, '#e11d48');
  await agent.patch(`/api/calendars/${cal.id}`).send({ color: 'rouge' }).expect(400);

  // Disabled calendars are hidden from the events.
  await agent.patch(`/api/calendars/${cal.id}`).send({ enabled: false }).expect(200);
  assert.equal((await agent.get('/api/calendars/events').expect(200)).body.length, 0);

  // Another user cannot see or touch it.
  const other = await loggedIn(app, db, 'autre');
  assert.deepEqual((await other.get('/api/calendars').expect(200)).body, []);
  await other.delete(`/api/calendars/${cal.id}`).expect(404);

  await agent.delete(`/api/calendars/${cal.id}`).expect(204);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM calendar_events').get().n, 0);
});

test('API agendas : une page qui n’est pas un agenda est signalée', async () => {
  const state = { calls: [], body: '<html>Connexion</html>' };
  const { app, db } = setup({ calendarFetch: fakeFetch(state) });
  const agent = await loggedIn(app, db);
  const { body } = await agent.post('/api/calendars').send({ url: 'https://example.com/agenda' }).expect(201);
  assert.match(body.last_error, /pas un agenda iCal/);
  assert.equal(body.event_count, 0);
});

test('agenda client : jours couverts et libellés horaires', async () => {
  const { eventDays, eventTime, eventsByDay } = await import('../client/src/agenda.js');
  const iso = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const rdv = { id: 1, all_day: false, start_at: iso(18, 14, 30), end_at: iso(18, 15) };
  const nuit = { id: 2, all_day: false, start_at: iso(19, 22), end_at: iso(20, 2) };
  const conges = { id: 3, all_day: true, start_at: '2026-12-21', end_at: '2026-12-24' };
  assert.deepEqual(eventDays(rdv), ['2026-12-18']);
  assert.deepEqual(eventDays(nuit), ['2026-12-19', '2026-12-20']);
  assert.deepEqual(eventDays(conges), ['2026-12-21', '2026-12-22', '2026-12-23']);
  assert.equal(eventTime(rdv, '2026-12-18'), '14:30 – 15:00');
  assert.equal(eventTime(nuit, '2026-12-19'), 'dès 22:00');
  assert.equal(eventTime(nuit, '2026-12-20'), 'jusqu’à 02:00');
  assert.equal(eventTime(conges, '2026-12-22'), 'Journée');
  const byDay = eventsByDay([rdv, { ...conges, id: 4, start_at: '2026-12-18', end_at: '2026-12-19' }]);
  assert.deepEqual(byDay['2026-12-18'].map((e) => e.id), [4, 1]);
});

test('parseIcs : TZID sans VTIMEZONE et heure flottante lus en heure de Paris', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:x1', 'DTSTART;TZID=America/New_York:20261218T090000', 'DTEND;TZID=America/New_York:20261218T100000', 'SUMMARY:NY', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:x2', 'DTSTART:20261218T173000', 'DTEND:20261218T181500', 'SUMMARY:Flottant', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:x3', 'DTSTART:20260710T090000', 'DURATION:PT1H', 'SUMMARY:Été', 'END:VEVENT',
    'END:VCALENDAR', '',
  ].join('\r\n');
  const events = parseIcs(ics, new Date('2026-06-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
  const by = Object.fromEntries(events.map((e) => [e.title, e]));
  assert.equal(by.NY.start_at, '2026-12-18T14:00:00.000Z');
  assert.equal(by.Flottant.start_at, '2026-12-18T16:30:00.000Z');
  assert.equal(by.Flottant.end_at, '2026-12-18T17:15:00.000Z');
  assert.equal(by['Été'].start_at, '2026-07-10T07:00:00.000Z');
  assert.equal(by['Été'].end_at, '2026-07-10T08:00:00.000Z');
});
