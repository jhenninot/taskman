import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiTokenStore } from '../src/apiTokens.js';
import { buildServer } from '../src/mcp/server.js';
import { fromLocal, htmlToMarkdown, markdownToHtml } from '../src/mcp/format.js';
import { loggedIn, setup } from './helpers.js';

const ACCEPT = 'application/json, text/event-stream';

async function withServer(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    server.close();
  }
}

function rpc(base, path, method, params, headers = {}) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: ACCEPT, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

async function callTool(base, token, name, args = {}) {
  const res = await rpc(base, `/mcp/${token}`, 'tools/call', { name, arguments: args });
  assert.equal(res.status, 200);
  const { result } = await res.json();
  const text = result.content[0].text;
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { data, isError: Boolean(result.isError) };
}

test('API tokens: created from a session, shown once, revocable, not usable to mint tokens', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body } = await agent.post('/api/tokens').send({ name: 'Claude' }).expect(201);
  assert.match(body.token, /^tm_/);
  assert.equal(body.hint, body.token.slice(-4));
  const { body: list } = await agent.get('/api/tokens').expect(200);
  assert.equal(list.length, 1);
  assert.equal(list[0].token, undefined, 'token never listed');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM api_tokens').all()).includes(body.token), 'only the hash is stored');

  await withServer(app, async (base) => {
    const auth = { authorization: `Bearer ${body.token}` };
    assert.equal((await fetch(`${base}/api/projects`, { headers: auth })).status, 200);
    assert.equal((await fetch(`${base}/api/tokens`, { headers: auth })).status, 403);
    assert.equal((await fetch(`${base}/api/projects`, { headers: { authorization: 'Bearer tm_faux' } })).status, 401);
  });
  await agent.delete(`/api/tokens/${body.id}`).expect(204);
  assert.equal(apiTokenStore(db).verify(body.token), null);
});

test('MCP endpoint: authentication by URL or bearer token', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: { token } } = await agent.post('/api/tokens').send({ name: 'Claude' });

  await withServer(app, async (base) => {
    const init = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };
    assert.equal((await rpc(base, '/mcp/tm_mauvais', 'initialize', init)).status, 401);
    assert.equal((await rpc(base, '/mcp', 'initialize', init)).status, 401);

    const res = await rpc(base, `/mcp/${token}`, 'initialize', init);
    assert.equal(res.status, 200);
    const { result } = await res.json();
    assert.equal(result.serverInfo.name, 'taskman');
    assert.match(result.instructions, /Taskman/);

    const viaHeader = await rpc(base, '/mcp', 'tools/list', {}, { authorization: `Bearer ${token}` });
    const { result: { tools } } = await viaHeader.json();
    const names = tools.map((t) => t.name);
    for (const n of ['get_overview', 'list_tasks', 'create_task', 'update_task', 'delete_task', 'add_stage', 'create_client']) {
      assert.ok(names.includes(n), n);
    }
    assert.equal(tools.find((t) => t.name === 'delete_task').annotations.destructiveHint, true);
    assert.equal(tools.find((t) => t.name === 'list_tasks').annotations.readOnlyHint, true);

    assert.equal((await fetch(`${base}/mcp/${token}`)).status, 405);
  });
});

test('MCP tools act on the token owner\'s data with the app rules', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: { token } } = await agent.post('/api/tokens').send({ name: 'Claude' });
  const other = await loggedIn(app, db, 'autre', 'motdepasse-autre');
  const { body: foreign } = await other.post('/api/tasks').send({ title: 'Pas à moi' });

  await withServer(app, async (base) => {
    const call = (name, args) => callTool(base, token, name, args);

    const { data: client } = await call('create_client', { name: 'Boulangerie Martin', email: 'paul@example.com' });
    const { data: project } = await call('create_project', { name: 'Site vitrine', client_id: client.id });
    assert.equal(project.client.name, 'Boulangerie Martin');
    assert.deepEqual(project.stages.map((s) => s.kind), ['todo', 'middle', 'done']);

    const { data: stages } = await call('add_stage', { project_id: project.id, name: 'Recette' });
    assert.deepEqual(stages.map((s) => s.name), ['Todo', 'En cours', 'Recette', 'Terminé']);
    const recette = stages.find((s) => s.name === 'Recette');

    const { data: task } = await call('create_task', {
      title: 'Maquette accueil', project_id: project.id, due: '2030-05-02T14:30',
      notes: '**Important** : voir avec Paul\n\n- logo\n- couleurs', link: 'https://jira.example.com/browse/BBAPTN-12',
    });
    assert.equal(task.due, '2030-05-02T14:30');
    assert.equal(task.reminder_minutes, 60);
    assert.equal(task.stage.name, 'Todo');
    assert.match(task.notes, /\*\*Important\*\*/);
    assert.match(task.notes, /- logo/);
    const stored = db.prepare('SELECT notes FROM tasks WHERE id = ?').get(task.id).notes;
    assert.match(stored, /<strong>Important<\/strong>/);

    const { data: moved } = await call('update_task', { task_id: task.id, stage_id: recette.id, due: null });
    assert.equal(moved.stage.name, 'Recette');
    assert.equal(moved.due, null);

    const { data: listed } = await call('list_tasks', { client_id: client.id, search: 'paul' });
    assert.equal(listed.count, 1);

    const { data: done } = await call('complete_task', { task_id: task.id });
    assert.equal(done.done, true);
    assert.equal(done.stage.name, 'Terminé');
    assert.equal((await call('list_tasks', {})).data.count, 0);
    assert.equal((await call('list_tasks', { status: 'done' })).data.count, 1);

    const denied = await call('get_task', { task_id: foreign.id });
    assert.equal(denied.isError, true);
    assert.match(denied.data, /introuvable/);
    const invalid = await call('update_task', { task_id: task.id, link: 'javascript:alert(1)' });
    assert.equal(invalid.isError, true);

    const { data: removed } = await call('delete_stage', { project_id: project.id, stage_id: recette.id });
    assert.equal(removed.stages.length, 3);
    await call('delete_task', { task_id: task.id });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE id = ?').get(task.id).n, 0);
  });
});

test('get_overview groups open tasks by local day', async () => {
  const now = new Date(2030, 0, 15, 12, 0);
  const tasks = [
    { id: 1, title: 'Retard', due_at: new Date(2030, 0, 14, 18).toISOString(), project_id: null, notes: '' },
    { id: 2, title: 'Ce matin', due_at: new Date(2030, 0, 15, 8).toISOString(), project_id: null, notes: '' },
    { id: 3, title: 'Ce soir', due_at: new Date(2030, 0, 15, 20).toISOString(), project_id: null, notes: '' },
    { id: 4, title: 'Dans 7 jours', due_at: new Date(2030, 0, 22, 9).toISOString(), project_id: null, notes: '' },
    { id: 5, title: 'Plus tard', due_at: new Date(2030, 0, 23, 9).toISOString(), project_id: null, notes: '' },
    { id: 6, title: 'Sans date', due_at: null, project_id: null, notes: '' },
  ];
  const api = async (_m, path) => (path.startsWith('/tasks') ? tasks : []);
  const server = buildServer(api, { now: () => now });
  const handler = server._registeredTools.get_overview.handler;
  const result = await handler({}, {});
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(data.overdue.map((t) => t.id), [1]);
  assert.deepEqual(data.today.map((t) => t.id), [2, 3]);
  assert.deepEqual(data.next_7_days.map((t) => t.id), [4]);
  assert.equal(data.open_without_due_date, 1);
});

test('format helpers', () => {
  assert.equal(new Date(fromLocal('2030-03-01')).getHours(), 9);
  assert.equal(fromLocal(''), null);
  assert.equal(fromLocal(undefined), undefined);
  assert.throws(() => fromLocal('demain'));
  assert.equal(htmlToMarkdown(markdownToHtml('Un *test*')).trim(), 'Un _test_');
});

test('MCP: priority and importance on create, update, list and overview', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: { token } } = await agent.post('/api/tokens').send({ name: 'Claude' });
  await withServer(app, async (base) => {
    const call = (name, args) => callTool(base, token, name, args);
    const { data: a } = await call('create_task', { title: 'Panne SSO', priority: 'urgent', importance: 'blocking' });
    assert.equal(a.priority, 'urgent');
    assert.equal(a.importance, 'blocking');
    const { data: b } = await call('create_task', { title: 'Relire doc' });
    assert.equal(b.priority, 'medium');
    assert.equal(b.importance, 'none');
    const { data: b2 } = await call('update_task', { task_id: b.id, priority: 'low', importance: 'minor' });
    assert.equal(b2.priority, 'low');
    assert.equal(b2.importance, 'minor');
    const { data: list } = await call('list_tasks', { priority: ['urgent'] });
    assert.deepEqual(list.tasks.map((t) => t.title), ['Panne SSO']);
    const { data: sorted } = await call('list_tasks', { sort: 'priority' });
    assert.deepEqual(sorted.tasks.map((t) => t.title), ['Panne SSO', 'Relire doc']);
    const { data: overview } = await call('get_overview', {});
    assert.deepEqual(overview.immediate.map((t) => t.title), ['Panne SSO']);
    const { isError } = await call('create_task', { title: 'x', priority: 'max' });
    assert.equal(isError, true);
  });
});
