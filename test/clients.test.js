import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loggedIn, setup } from './helpers.js';

test('clients CRUD and project attachment', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: c } = await agent.post('/api/clients').send({ name: ' Boulangerie Martin ', email: 'paul@example.com', color: '#D97706' }).expect(201);
  assert.equal(c.name, 'Boulangerie Martin');
  assert.equal(c.color, '#d97706');
  assert.equal(c.archived, false);
  await agent.post('/api/clients').send({ name: '' }).expect(400);
  await agent.post('/api/clients').send({ name: 'X', archived: 'oui' }).expect(400);

  const { body: p } = await agent.post('/api/projects').send({ name: 'Site vitrine', client_id: c.id }).expect(201);
  assert.equal(p.client_id, c.id);
  await agent.post('/api/projects').send({ name: 'Autre', client_id: 9999 }).expect(400);

  const { body: list } = await agent.get('/api/clients').expect(200);
  assert.equal(list[0].project_count, 1);

  const { body: renamed } = await agent.patch(`/api/projects/${p.id}`).send({ name: 'Site' }).expect(200);
  assert.equal(renamed.client_id, c.id, 'client kept when not sent');
  const { body: detached } = await agent.patch(`/api/projects/${p.id}`).send({ client_id: null }).expect(200);
  assert.equal(detached.client_id, null);
  await agent.patch(`/api/projects/${p.id}`).send({ client_id: c.id }).expect(200);

  const { body: archived } = await agent.patch(`/api/clients/${c.id}`).send({ archived: true, phone: '06 12' }).expect(200);
  assert.equal(archived.archived, true);
  assert.equal(archived.email, 'paul@example.com', 'unsent fields kept');

  await agent.delete(`/api/clients/${c.id}`).expect(204);
  const { body: projects } = await agent.get('/api/projects').expect(200);
  assert.equal(projects.length, 1, 'deleting a client keeps its projects');
  assert.equal(projects[0].client_id, null);
});

test('clients are private to their owner', async () => {
  const { app, db } = setup();
  const alice = await loggedIn(app, db, 'alice', 'alice-password');
  const { body: c } = await alice.post('/api/clients').send({ name: 'Secret' }).expect(201);
  const bob = await loggedIn(app, db, 'bob', 'bob-password');
  assert.equal((await bob.get('/api/clients')).body.length, 0);
  await bob.patch(`/api/clients/${c.id}`).send({ name: 'hack' }).expect(404);
  await bob.delete(`/api/clients/${c.id}`).expect(404);
  await bob.post('/api/projects').send({ name: 'P', client_id: c.id }).expect(400);
});

test('groupByClient et filterByClient (front)', async () => {
  const { groupByClient, filterByClient } = await import('../client/src/clients.js');
  const clients = [
    { id: 1, name: 'Zèbre', archived: false },
    { id: 2, name: 'Archivé', archived: true },
    { id: 3, name: 'abeille', archived: false },
    { id: 4, name: 'Vide', archived: false },
  ];
  const projects = [
    { id: 10, client_id: 1 }, { id: 11, client_id: 2 }, { id: 12, client_id: 3 }, { id: 13, client_id: null },
  ];
  const groups = groupByClient(projects, clients);
  assert.deepEqual(groups.map((g) => g.client?.id ?? null), [3, 1, 2, null], 'actifs triés, archivés ensuite, Sans client en dernier, vides omis');

  const tasks = [{ id: 1, project_id: 10 }, { id: 2, project_id: 13 }, { id: 3, project_id: null }];
  assert.equal(filterByClient(projects, tasks, 'all').tasks.length, 3);
  assert.deepEqual(filterByClient(projects, tasks, 1).tasks.map((t) => t.id), [1]);
  const none = filterByClient(projects, tasks, 'none');
  assert.deepEqual(none.projects.map((p) => p.id), [13]);
  assert.deepEqual(none.tasks.map((t) => t.id), [2, 3]);
});
