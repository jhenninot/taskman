import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { buildTaskCalendar, foldLine, notesToText } from '../src/taskFeed.js';
import { createUser } from '../src/auth.js';
import { loggedIn, setup } from './helpers.js';

const NOW = new Date(2026, 11, 17, 10, 0);
const unfold = (ics) => ics.replace(/\r\n /g, '');

test('buildTaskCalendar: all-day free events, overdue moved to today, text escaped', () => {
  const ics = buildTaskCalendar([
    { id: 1, title: 'Valider planning, lot 3', notes: '<p>Voir <b>Marc</b>; vite</p><ul><li>dates</li></ul>', due_at: '2026-12-19',
      reminder_hour: 10, priority: 'urgent', importance: 'major', link: '', updated_at: '2026-12-17T09:00:00.000Z',
      project_name: 'Lot 3', client_name: 'Client Alpha' },
    { id: 2, title: 'Relancer facture', notes: '', due_at: '2026-12-15', priority: 'medium', importance: 'none',
      link: 'https://exemple.fr', updated_at: '2026-12-10T09:00:00.000Z' },
    { id: 3, title: 'Très vieille', notes: '', due_at: '2026-01-01', priority: 'medium' },
  ], { baseUrl: 'https://taskman.exemple.fr', now: NOW });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines folded');
  const text = unfold(ics);
  assert.match(text, /UID:task-1@taskman\r\nDTSTAMP:\d{8}T\d{6}Z\r\nLAST-MODIFIED:20261217T090000Z/);
  assert.match(text, /DTSTART;VALUE=DATE:20261219\r\nDTEND;VALUE=DATE:20261220/);
  assert.match(text, /SUMMARY:☐ ⚡ Valider planning\\, lot 3 · Lot 3/);
  assert.match(text, /Client Alpha › Lot 3\\nPriorité : Traitement immédiat · Importance : Majeure\\nRappel à 10 h/);
  assert.match(text, /Voir Marc\\; vite\\n• dates/);
  assert.match(text, /URL:https:\/\/taskman.exemple.fr\/\?task=1/);
  assert.match(text, /TRANSP:TRANSPARENT/);
  assert.doesNotMatch(text, /VALARM/);
  // Overdue: shown today, flagged.
  assert.match(text, /UID:task-2@taskman[\s\S]*?DTSTART;VALUE=DATE:20261217[\s\S]*?SUMMARY:☐ ⚠ Relancer facture\r\n/);
  assert.match(text, /En retard : échéance du 15\/12\/2026/);
  assert.doesNotMatch(text, /task-3@/);
});

test('foldLine keeps UTF-8 characters whole', () => {
  const folded = foldLine(`SUMMARY:${'é'.repeat(80)}`);
  assert.ok(folded.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(folded.replace(/\r\n /g, ''), `SUMMARY:${'é'.repeat(80)}`);
});

test('notesToText', () => {
  assert.equal(notesToText('<p>a &amp; b</p><p><img src="/x">c</p>'), 'a & b\n[image]c');
});

test('task feed: secret address, open dated tasks of the owner only, renew and delete', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  assert.deepEqual((await agent.get('/api/task-feed').expect(200)).body, { url: null });
  const { body: feed } = await agent.post('/api/task-feed').expect(201);
  assert.match(feed.url, /^http:\/\/.+\/ical\/tf_[\w-]{43}\.ics$/);
  const path = new URL(feed.url).pathname;

  const { body: p } = await agent.post('/api/projects').send({ name: 'Vélo' }).expect(201);
  await agent.post('/api/tasks').send({ title: 'Changer la chaîne', project_id: p.id, due_at: '2030-05-14' }).expect(201);
  await agent.post('/api/tasks').send({ title: 'Sans date', project_id: p.id }).expect(201);
  const { body: done } = await agent.post('/api/tasks').send({ title: 'Déjà fait', project_id: p.id, due_at: '2030-05-15' }).expect(201);
  await agent.patch(`/api/tasks/${done.id}`).send({ done: true }).expect(200);

  createUser(db, 'autre', 'motdepasse-solide');
  const other = request.agent(app);
  await other.post('/api/auth/login').send({ username: 'autre', password: 'motdepasse-solide' }).expect(200);
  await other.post('/api/tasks').send({ title: 'Secret de l’autre', due_at: '2030-05-14' }).expect(201);

  const res = await request(app).get(path).expect(200);
  assert.match(res.headers['content-type'], /^text\/calendar/);
  const text = unfold(res.text);
  assert.match(text, /SUMMARY:☐ Changer la chaîne · Vélo/);
  assert.match(text, /CATEGORIES:Vélo/);
  assert.doesNotMatch(text, /Sans date|Déjà fait|Secret/);
  assert.ok((await agent.get('/api/task-feed').expect(200)).body.last_used_at);

  await request(app).get('/ical/tf_invalide.ics').expect(404);
  const { body: renewed } = await agent.post('/api/task-feed').expect(201);
  assert.notEqual(renewed.url, feed.url);
  await request(app).get(path).expect(404);
  await agent.delete('/api/task-feed').expect(204);
  await request(app).get(new URL(renewed.url).pathname).expect(404);
  await request(app).get('/api/task-feed').expect(401);
});
