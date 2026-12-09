import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createUser, ensureAdmin } from '../src/auth.js';
import { loggedIn, setup } from './helpers.js';

const quiet = { info() {}, warn() {} };

test('the API refuses requests without a session', async () => {
  const { app } = setup();
  await request(app).get('/api/tasks').expect(401);
  await request(app).get('/api/projects').expect(401);
  await request(app).post('/api/push/subscribe').send({}).expect(401);
  await request(app).get('/api/auth/me').expect(401);
});

test('health check is public', async () => {
  const { app } = setup();
  await request(app).get('/api/health').expect(200, { ok: true });
});

test('login with good credentials sets an httpOnly session cookie', async () => {
  const { app, db } = setup();
  createUser(db, 'julien', 'motdepasse-solide');
  const res = await request(app).post('/api/auth/login').send({ username: 'Julien', password: 'motdepasse-solide' }).expect(200);
  assert.equal(res.body.user.username, 'julien');
  const cookie = res.headers['set-cookie'][0];
  assert.match(cookie, /taskman_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  // The raw token is never stored.
  const token = cookie.split(';')[0].split('=')[1];
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?').get(token).n, 0);
});

test('login with a wrong password fails, then gets rate limited', async () => {
  const { app, db } = setup();
  createUser(db, 'julien', 'motdepasse-solide');
  for (let i = 0; i < 10; i++) {
    await request(app).post('/api/auth/login').send({ username: 'julien', password: 'nope' }).expect(401);
  }
  await request(app).post('/api/auth/login').send({ username: 'julien', password: 'motdepasse-solide' }).expect(429);
});

test('logout invalidates the session', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  await agent.get('/api/auth/me').expect(200);
  await agent.post('/api/auth/logout').expect(204);
  await agent.get('/api/auth/me').expect(401);
});

test('password change checks the current password and keeps the user logged in', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  await agent.post('/api/auth/password').send({ currentPassword: 'wrong', newPassword: 'nouveau-mdp-123' }).expect(400);
  await agent.post('/api/auth/password').send({ currentPassword: 'motdepasse-solide', newPassword: 'court' }).expect(400);
  await agent.post('/api/auth/password').send({ currentPassword: 'motdepasse-solide', newPassword: 'nouveau-mdp-123' }).expect(204);
  await agent.get('/api/auth/me').expect(200);
  await request(app).post('/api/auth/login').send({ username: 'julien', password: 'nouveau-mdp-123' }).expect(200);
  await request(app).post('/api/auth/login').send({ username: 'julien', password: 'motdepasse-solide' }).expect(401);
});

test('ensureAdmin creates the first account only once', () => {
  const { db } = setup();
  ensureAdmin(db, { username: 'admin', password: 'admin-password' }, quiet);
  ensureAdmin(db, { username: 'other', password: 'other-password' }, quiet);
  const users = db.prepare('SELECT username FROM users').all();
  assert.deepEqual(users, [{ username: 'admin' }]);
  assert.throws(() => ensureAdmin(setup().db, { username: 'a', password: 'short' }, quiet));
});
