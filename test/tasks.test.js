import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser } from '../src/auth.js';
import { scheduleReminder } from '../src/routes/tasks.js';
import { loggedIn, setup } from './helpers.js';

test('projects CRUD with open task count', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Maison', color: '#FF0000' }).expect(201);
  assert.equal(p.color, '#ff0000');
  await agent.post('/api/tasks').send({ title: 'Peindre', project_id: p.id }).expect(201);
  const { body: list } = await agent.get('/api/projects').expect(200);
  assert.equal(list[0].open_count, 1);
  await agent.patch(`/api/projects/${p.id}`).send({ name: 'Garage' }).expect(200);
  await agent.post('/api/projects').send({ name: '  ' }).expect(400);
  await agent.post('/api/projects').send({ name: 'X', color: 'red' }).expect(400);
  await agent.delete(`/api/projects/${p.id}`).expect(204);
  const { body: tasks } = await agent.get('/api/tasks').expect(200);
  assert.equal(tasks.length, 0, 'deleting a project deletes its tasks');
});

test('tasks CRUD, filters and done toggle', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Vélo' }).expect(201);
  const { body: t1 } = await agent.post('/api/tasks').send({ title: 'Changer la chaîne', project_id: p.id, due_at: '2030-05-14' }).expect(201);
  await agent.post('/api/tasks').send({ title: 'Sans projet' }).expect(201);
  assert.equal(t1.done, false);
  assert.equal(t1.due_at, '2030-05-14');
  assert.equal(t1.reminder_hour, 8, 'default reminder (8 h) applies when there is a due date');
  assert.equal(new Date(t1.remind_at).getTime(), new Date(2030, 4, 14, 8).getTime());
  const { body: moved } = await agent.patch(`/api/tasks/${t1.id}`).send({ due_at: '2030-05-20', reminder_hour: 18 }).expect(200);
  assert.equal(new Date(moved.remind_at).getTime(), new Date(2030, 4, 20, 18).getTime());
  // Older clients still send a date-time: only its day is kept.
  const { body: legacy } = await agent.patch(`/api/tasks/${t1.id}`).send({ due_at: new Date(2030, 4, 21, 15, 30).toISOString() }).expect(200);
  assert.equal(legacy.due_at, '2030-05-21');
  assert.equal(legacy.reminder_hour, 18);
  await agent.patch(`/api/tasks/${t1.id}`).send({ due_at: '2030-02-30' }).expect(400);
  await agent.patch(`/api/tasks/${t1.id}`).send({ reminder_hour: 24 }).expect(400);

  assert.equal((await agent.get(`/api/tasks?project_id=${p.id}`)).body.length, 1);
  assert.equal((await agent.get('/api/tasks?project_id=none')).body.length, 1);

  const { body: done } = await agent.patch(`/api/tasks/${t1.id}`).send({ done: true }).expect(200);
  assert.equal(done.done, true);
  assert.ok(done.done_at);
  assert.equal((await agent.get('/api/tasks?done=0')).body.length, 1);

  await agent.patch(`/api/tasks/${t1.id}`).send({ done: 'yes' }).expect(400);
  await agent.patch(`/api/tasks/${t1.id}`).send({ due_at: 'pas une date' }).expect(400);
  await agent.patch(`/api/tasks/${t1.id}`).send({ title: '' }).expect(400);
  await agent.delete(`/api/tasks/${t1.id}`).expect(204);
  await agent.get(`/api/tasks/${t1.id}`).expect(404);
});

test('a user cannot see or touch another user\'s data', async () => {
  const { app, db } = setup();
  const alice = await loggedIn(app, db, 'alice', 'alice-password');
  const { body: p } = await alice.post('/api/projects').send({ name: 'Privé' }).expect(201);
  const { body: t } = await alice.post('/api/tasks').send({ title: 'Secret' }).expect(201);

  const bob = await loggedIn(app, db, 'bob', 'bob-password');
  assert.equal((await bob.get('/api/tasks')).body.length, 0);
  assert.equal((await bob.get('/api/projects')).body.length, 0);
  await bob.get(`/api/tasks/${t.id}`).expect(404);
  await bob.patch(`/api/tasks/${t.id}`).send({ title: 'hack' }).expect(404);
  await bob.delete(`/api/projects/${p.id}`).expect(404);
  await bob.post('/api/tasks').send({ title: 'Intrus', project_id: p.id }).expect(400);
});

test('scheduleReminder: the due day at the reminder hour, already past = considered sent', () => {
  const now = new Date(2026, 11, 9, 11, 0);
  assert.deepEqual(scheduleReminder(null, 8, now), { remind_at: null, reminded_at: null });
  assert.deepEqual(scheduleReminder('2026-12-09', null, now), { remind_at: null, reminded_at: null });
  assert.deepEqual(scheduleReminder('2026-12-09', 14, now), { remind_at: new Date(2026, 11, 9, 14).toISOString(), reminded_at: null });
  assert.deepEqual(scheduleReminder('2026-12-10', 8, now), { remind_at: new Date(2026, 11, 10, 8).toISOString(), reminded_at: null });
  // The hour has passed (same day or an earlier day): no notification.
  assert.equal(scheduleReminder('2026-12-09', 8, now).reminded_at, now.toISOString());
  assert.equal(scheduleReminder('2026-12-01', 22, now).reminded_at, now.toISOString());
});

test('non-JSON writes are rejected', async () => {
  const { app, db } = setup();
  createUser(db, 'x', 'x-password');
  const agent = await loggedIn(app, db, 'julien', 'motdepasse-solide');
  await agent.post('/api/tasks').set('Content-Type', 'application/x-www-form-urlencoded').send('title=hack').expect(415);
});

test('search tasks with q and attach links (link field first, then notes)', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: t } = await agent.post('/api/tasks').send({ title: 'Corriger l\'export PDF', notes: '<p>Voir 100% du rendu</p>' }).expect(201);
  await agent.post('/api/tasks').send({ title: 'Acheter du pain' }).expect(201);

  assert.equal((await agent.get('/api/tasks?q=export%20pdf')).body.length, 1);
  assert.equal((await agent.get('/api/tasks?q=100%25')).body.length, 1, '% is matched literally');
  assert.equal((await agent.get('/api/tasks?q=50%25')).body.length, 0);
  assert.equal((await agent.get('/api/tasks?limit=1')).body.length, 1);

  let r = await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'https://jira.example/browse/BBAPTN-1', title: 'Ticket' }).expect(200);
  assert.equal(r.body.placed, 'link');
  assert.equal(r.body.task.link, 'https://jira.example/browse/BBAPTN-1');

  r = await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'https://doc.example/a?x=1&y=2', title: 'Doc <A>' }).expect(200);
  assert.equal(r.body.placed, 'notes');
  assert.match(r.body.task.notes, /<h3>Liens<\/h3><ul><li><a href="https:\/\/doc.example\/a\?x=1&amp;y=2"[^>]*>Doc &lt;A&gt;<\/a><\/li><\/ul>$/);

  r = await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'https://doc.example/b' }).expect(200);
  assert.equal(r.body.placed, 'notes');
  assert.equal((r.body.task.notes.match(/<h3>Liens<\/h3>/g) ?? []).length, 1, 'reuses the existing Liens list');
  assert.match(r.body.task.notes, /<li><a href="https:\/\/doc.example\/b"[^>]*>https:\/\/doc.example\/b<\/a><\/li><\/ul>$/);

  r = await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'https://doc.example/a?x=1&y=2' }).expect(200);
  assert.equal(r.body.placed, 'already');
  assert.equal((await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'https://jira.example/browse/BBAPTN-1' })).body.placed, 'already');

  await agent.post(`/api/tasks/${t.id}/links`).send({ url: 'javascript:alert(1)' }).expect(400);
  await agent.post(`/api/tasks/${t.id}/links`).send({}).expect(400);
});
