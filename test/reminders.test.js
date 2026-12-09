import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDueReminders } from '../src/reminders.js';
import { loggedIn, setup } from './helpers.js';

const sub = (endpoint) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } });

test('push subscriptions are validated and saved', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body } = await agent.get('/api/push/public-key').expect(200);
  assert.equal(body.publicKey, 'test-public-key');
  await agent.post('/api/push/subscribe').send({ endpoint: 'http://insecure' }).expect(400);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/1')).expect(201);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/1')).expect(201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 1);
  await agent.post('/api/push/unsubscribe').send({ endpoint: 'https://push.example/1' }).expect(204);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
});

test('due reminders are sent once, to every device, and dead devices are dropped', async () => {
  const { app, db, notifier, sent } = setup();
  const agent = await loggedIn(app, db);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/phone')).expect(201);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/gone')).expect(201);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Rando' }).expect(201);
  const due = new Date(Date.now() + 60 * 60_000);
  const { body: task } = await agent.post('/api/tasks')
    .send({ title: 'Préparer le sac', project_id: p.id, due_at: due.toISOString(), reminder_minutes: 30 }).expect(201);
  await agent.post('/api/tasks').send({ title: 'Plus tard', due_at: new Date(Date.now() + 5 * 3600_000).toISOString() }).expect(201);

  // Before the reminder time: nothing.
  assert.equal(await runDueReminders(db, notifier, new Date(due - 31 * 60_000)), 0);
  assert.equal(sent.length, 0);

  // At the reminder time: one notification on the live device.
  const at = new Date(due - 30 * 60_000);
  assert.equal(await runDueReminders(db, notifier, at), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.title, 'Préparer le sac');
  assert.equal(sent[0].message.body, 'Échéance dans 30 min · Rando');
  assert.equal(sent[0].message.url, `/?task=${task.id}`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 1, '410 drops the subscription');

  // Never twice.
  assert.equal(await runDueReminders(db, notifier, new Date(at.getTime() + 60_000)), 0);
  assert.equal(sent.length, 1);
});

test('done tasks are not reminded, and changing the due date re-arms the reminder', async () => {
  const { app, db, notifier, sent } = setup();
  const agent = await loggedIn(app, db);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/phone')).expect(201);
  const due = new Date(Date.now() + 60 * 60_000);
  const { body: t } = await agent.post('/api/tasks').send({ title: 'Courses', due_at: due.toISOString() }).expect(201);
  await agent.patch(`/api/tasks/${t.id}`).send({ done: true }).expect(200);
  assert.equal(await runDueReminders(db, notifier, due), 0);

  await agent.patch(`/api/tasks/${t.id}`).send({ done: false }).expect(200);
  assert.equal(await runDueReminders(db, notifier, due), 1);
  assert.equal(sent.length, 1);

  const later = new Date(due.getTime() + 2 * 3600_000);
  await agent.patch(`/api/tasks/${t.id}`).send({ due_at: later.toISOString() }).expect(200);
  assert.equal(await runDueReminders(db, notifier, later), 1);
  assert.equal(sent.length, 2);
});

test('the test endpoint reports how many devices got the notification', async () => {
  const { app, db, sent } = setup();
  const agent = await loggedIn(app, db);
  await agent.post('/api/push/subscribe').send(sub('https://push.example/phone')).expect(201);
  const { body } = await agent.post('/api/push/test').expect(200);
  assert.equal(body.delivered, 1);
  assert.equal(sent[0].message.tag, 'taskman-test');
});
