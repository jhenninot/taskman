import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIGRATIONS, openDb } from '../src/db.js';
import { loggedIn, setup } from './helpers.js';

const names = (stages) => stages.map((s) => s.name);

test('migration v2 gives existing projects default stages and places tasks by done flag', () => {
  const file = `/tmp/taskman-migration-${process.pid}-${Date.now()}.db`;
  const old = new Database(file);
  old.exec(MIGRATIONS[0]);
  old.pragma('user_version = 1');
  old.exec(`
    INSERT INTO users (id, username, password_hash) VALUES (1, 'j', 'x');
    INSERT INTO projects (id, user_id, name) VALUES (1, 1, 'Maison');
    INSERT INTO tasks (user_id, project_id, title, done) VALUES (1, 1, 'A faire', 0), (1, 1, 'Fait', 1), (1, NULL, 'Sans projet', 0);`);
  old.close();

  const db = openDb(file);
  const stages = db.prepare('SELECT * FROM stages ORDER BY position').all();
  assert.deepEqual(stages.map((s) => [s.name, s.kind, s.position]), [['Todo', 'todo', 0], ['En cours', 'middle', 1], ['Terminé', 'done', 2]]);
  const kind = (title) => db.prepare('SELECT s.kind FROM tasks t LEFT JOIN stages s ON s.id = t.stage_id WHERE t.title = ?').get(title).kind;
  assert.equal(kind('A faire'), 'todo');
  assert.equal(kind('Fait'), 'done');
  assert.equal(kind('Sans projet'), null);
  db.close();
});

test('new projects get Todo / En cours / Terminé and tasks start in Todo', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Vélo' }).expect(201);
  assert.deepEqual(names(p.stages), ['Todo', 'En cours', 'Terminé']);
  const { body: t } = await agent.post('/api/tasks').send({ title: 'Graisser', project_id: p.id }).expect(201);
  assert.equal(t.stage_id, p.stages[0].id);
  const { body: list } = await agent.get('/api/projects').expect(200);
  assert.equal(list[0].stages[0].task_count, 1);
  const { body: loose } = await agent.post('/api/tasks').send({ title: 'Libre' }).expect(201);
  assert.equal(loose.stage_id, null);
  await agent.post('/api/tasks').send({ title: 'X', stage_id: p.stages[0].id }).expect(400);
});

test('moving between stages keeps the done flag in sync, and the checkbox moves the card', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Maison' }).expect(201);
  const [todo, doing, done] = p.stages;
  const { body: t } = await agent.post('/api/tasks').send({ title: 'Peindre', project_id: p.id }).expect(201);

  let { body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ stage_id: doing.id, position: 1.5 }).expect(200);
  assert.equal(r.stage_id, doing.id);
  assert.equal(r.position, 1.5);
  assert.equal(r.done, false);

  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ stage_id: done.id }).expect(200));
  assert.equal(r.done, true);
  assert.ok(r.done_at);

  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ done: false }).expect(200));
  assert.equal(r.stage_id, todo.id, 'unchecking sends the task back to Todo');
  assert.equal(r.done_at, null);

  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ stage_id: doing.id }).expect(200));
  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ done: true }).expect(200));
  assert.equal(r.stage_id, done.id, 'checking sends the task to Terminé');

  const { body: other } = await agent.post('/api/projects').send({ name: 'Garage' }).expect(201);
  await agent.patch(`/api/tasks/${t.id}`).send({ stage_id: other.stages[1].id }).expect(400);
  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ project_id: other.id }).expect(200));
  assert.equal(r.stage_id, other.stages[2].id, 'a done task moved to another project lands in its Terminé');
  ({ body: r } = await agent.patch(`/api/tasks/${t.id}`).send({ project_id: null }).expect(200));
  assert.equal(r.stage_id, null);
  await agent.patch(`/api/tasks/${t.id}`).send({ position: 'x' }).expect(400);
});

test('middle stages can be added, renamed, reordered and deleted; fixed ones cannot', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: p } = await agent.post('/api/projects').send({ name: 'Projet' }).expect(201);
  const [todo, doing, done] = p.stages;
  const base = `/api/projects/${p.id}/stages`;

  let { body: stages } = await agent.post(base).send({ name: 'À valider' }).expect(201);
  assert.deepEqual(names(stages), ['Todo', 'En cours', 'À valider', 'Terminé']);
  const review = stages[2];
  await agent.post(base).send({ name: ' ' }).expect(400);

  ({ body: stages } = await agent.patch(`${base}/${doing.id}`).send({ name: 'Atelier' }).expect(200));
  assert.equal(stages[1].name, 'Atelier');
  await agent.patch(`${base}/${todo.id}`).send({ name: 'Nope' }).expect(400);
  await agent.patch(`${base}/${done.id}`).send({ name: 'Nope' }).expect(400);

  ({ body: stages } = await agent.put(`${base}/order`).send({ ids: [review.id, doing.id] }).expect(200));
  assert.deepEqual(names(stages), ['Todo', 'À valider', 'Atelier', 'Terminé']);
  await agent.put(`${base}/order`).send({ ids: [review.id] }).expect(400);
  await agent.put(`${base}/order`).send({ ids: [review.id, todo.id] }).expect(400);

  // Deleting "Atelier" moves its tasks to the end of the previous stage ("À valider").
  const { body: a } = await agent.post('/api/tasks').send({ title: 'A', project_id: p.id, stage_id: review.id }).expect(201);
  const { body: b } = await agent.post('/api/tasks').send({ title: 'B', project_id: p.id, stage_id: doing.id }).expect(201);
  const { body: del } = await agent.delete(`${base}/${doing.id}`).expect(200);
  assert.equal(del.moved, 1);
  assert.deepEqual(names(del.stages), ['Todo', 'À valider', 'Terminé']);
  const { body: bAfter } = await agent.get(`/api/tasks/${b.id}`).expect(200);
  assert.equal(bAfter.stage_id, review.id);
  assert.ok(bAfter.position > a.position);

  await agent.delete(`${base}/${todo.id}`).expect(400);
  await agent.delete(`${base}/${done.id}`).expect(400);
  await agent.delete(`${base}/999`).expect(404);

  // Another user cannot touch these stages.
  const bob = await loggedIn(app, db, 'bob', 'bob-password');
  await bob.post(base).send({ name: 'Intrus' }).expect(404);
  await bob.patch(`/api/tasks/${a.id}`).send({ stage_id: review.id }).expect(404);
});

test('moving a task to another project lands in Todo (Terminé if done), and Annuler puts it back', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const a = (await agent.post('/api/projects').send({ name: 'A' }).expect(201)).body;
  const b = (await agent.post('/api/projects').send({ name: 'B' }).expect(201)).body;
  const middle = a.stages.find((s) => s.kind === 'middle');
  const task = (await agent.post('/api/tasks').send({ title: 'T', project_id: a.id }).expect(201)).body;
  const placed = (await agent.patch(`/api/tasks/${task.id}`).send({ stage_id: middle.id, position: 7 }).expect(200)).body;

  const moved = (await agent.patch(`/api/tasks/${task.id}`).send({ project_id: b.id }).expect(200)).body;
  assert.equal(moved.project_id, b.id);
  assert.equal(moved.stage_id, b.stages.find((s) => s.kind === 'todo').id);

  // Annuler: back to its project, stage and position.
  const back = (await agent.patch(`/api/tasks/${task.id}`)
    .send({ project_id: a.id, stage_id: placed.stage_id, position: placed.position }).expect(200)).body;
  assert.deepEqual([back.project_id, back.stage_id, back.position, back.done], [a.id, middle.id, 7, false]);

  // A done task stays done and goes to Terminé; undoing to « Sans projet » clears the stage.
  await agent.patch(`/api/tasks/${task.id}`).send({ done: true }).expect(200);
  const doneMoved = (await agent.patch(`/api/tasks/${task.id}`).send({ project_id: b.id }).expect(200)).body;
  assert.equal(doneMoved.stage_id, b.stages.find((s) => s.kind === 'done').id);
  assert.equal(doneMoved.done, true);
  const inbox = (await agent.patch(`/api/tasks/${task.id}`).send({ project_id: null }).expect(200)).body;
  assert.deepEqual([inbox.project_id, inbox.stage_id], [null, null]);
});
