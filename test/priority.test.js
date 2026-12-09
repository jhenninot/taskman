import assert from 'node:assert/strict';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { MIGRATIONS } from '../src/db.js';
import { loggedIn, setup } from './helpers.js';
import { byPriority, matchesFilter } from '../client/src/priority.js';

const PRIORITY_MIGRATION = 7;

test('migration v8: existing tasks become medium priority, no importance', () => {
  const db = new Database(':memory:');
  for (let v = 0; v < PRIORITY_MIGRATION; v++) {
    const step = MIGRATIONS[v];
    if (typeof step === 'function') step(db); else db.exec(step);
  }
  db.prepare("INSERT INTO users (username, password_hash) VALUES ('j', 'x')").run();
  db.prepare("INSERT INTO tasks (user_id, title) VALUES (1, 'ancienne')").run();
  db.exec(MIGRATIONS[PRIORITY_MIGRATION]);
  assert.deepEqual(db.prepare('SELECT priority, importance FROM tasks').get(), { priority: 'medium', importance: 'none' });
  assert.throws(() => db.prepare("UPDATE tasks SET priority = 'max'").run(), /CHECK/);
});

test('tasks: priority and importance defaults, update, validation', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: t } = await agent.post('/api/tasks').send({ title: 'Par défaut' }).expect(201);
  assert.equal(t.priority, 'medium');
  assert.equal(t.importance, 'none');

  const { body: u } = await agent.post('/api/tasks').send({ title: 'SSO', priority: 'urgent', importance: 'blocking' }).expect(201);
  assert.equal(u.priority, 'urgent');
  assert.equal(u.importance, 'blocking');

  const { body: p } = await agent.patch(`/api/tasks/${t.id}`).send({ priority: 'low' }).expect(200);
  assert.equal(p.priority, 'low');
  assert.equal(p.importance, 'none', 'fields not sent are kept');
  const { body: p2 } = await agent.patch(`/api/tasks/${t.id}`).send({ title: 'Renommée' }).expect(200);
  assert.equal(p2.priority, 'low');

  await agent.post('/api/tasks').send({ title: 'x', priority: 'immediate' }).expect(400);
  await agent.patch(`/api/tasks/${t.id}`).send({ importance: 'critique' }).expect(400);
});

test('tasks list: filter and sort by priority', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const soon = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
  await agent.post('/api/tasks').send({ title: 'basse', priority: 'low', due_at: soon(1) });
  await agent.post('/api/tasks').send({ title: 'immédiate', priority: 'urgent' });
  await agent.post('/api/tasks').send({ title: 'haute tard', priority: 'high', due_at: soon(48), importance: 'major' });
  await agent.post('/api/tasks').send({ title: 'haute tôt', priority: 'high', due_at: soon(2) });

  const { body: byDue } = await agent.get('/api/tasks').expect(200);
  assert.deepEqual(byDue.map((t) => t.title), ['basse', 'haute tôt', 'haute tard', 'immédiate']);
  const { body: sorted } = await agent.get('/api/tasks?sort=priority').expect(200);
  assert.deepEqual(sorted.map((t) => t.title), ['immédiate', 'haute tôt', 'haute tard', 'basse']);
  const { body: high } = await agent.get('/api/tasks?priority=high,urgent').expect(200);
  assert.equal(high.length, 3);
  const { body: major } = await agent.get('/api/tasks?importance=major').expect(200);
  assert.deepEqual(major.map((t) => t.title), ['haute tard']);
  await agent.get('/api/tasks?priority=nope').expect(400);
});

test('client helpers: sort by priority then due date, filter', () => {
  const rows = [
    { title: 'a', priority: 'low', due_at: '2030-01-01T08:00:00Z' },
    { title: 'b', priority: 'urgent' },
    { title: 'c', priority: 'high', due_at: '2030-01-03T08:00:00Z' },
    { title: 'd', priority: 'high', due_at: '2030-01-02T08:00:00Z' },
    { title: 'e' },
  ];
  assert.deepEqual([...rows].sort(byPriority).map((t) => t.title), ['b', 'd', 'c', 'e', 'a']);
  assert.equal(matchesFilter({ priority: 'high', importance: 'none' }, { priority: 'high' }), true);
  assert.equal(matchesFilter({}, { importance: 'none', priority: 'medium' }), true, 'missing values count as defaults');
  assert.equal(matchesFilter({ importance: 'minor' }, { importance: 'blocking' }), false);
});
