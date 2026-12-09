import request from 'supertest';
import { createApp } from '../src/app.js';
import { createUser } from '../src/auth.js';
import { openDb } from '../src/db.js';
import { createNotifier } from '../src/push.js';

export function setup(options = {}) {
  const db = openDb(':memory:');
  const sent = [];
  const notifier = createNotifier(db, {
    vapid: { publicKey: 'test-public-key', privateKey: 'x' },
    send: async (sub, payload) => {
      if (sub.endpoint.includes('gone')) {
        const err = new Error('Gone');
        err.statusCode = 410;
        throw err;
      }
      sent.push({ endpoint: sub.endpoint, message: JSON.parse(payload) });
    },
  });
  const app = createApp(db, { notifier, secureCookies: false, defaultReminderMinutes: 60, ...options });
  return { db, app, notifier, sent };
}

export async function loggedIn(app, db, username = 'julien', password = 'motdepasse-solide') {
  createUser(db, username, password);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username, password }).expect(200);
  return agent;
}
