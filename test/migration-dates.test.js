import assert from 'node:assert/strict';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { MIGRATIONS } from '../src/db.js';

test('migration v10 : échéances ramenées au jour, rappel sur le créneau 8 h-22 h le plus proche', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  for (const step of MIGRATIONS.slice(0, 9)) {
    if (typeof step === 'function') step(db); else db.exec(step);
  }
  db.prepare("INSERT INTO users (id, username, password_hash) VALUES (1, 'u', 'x')").run();
  const add = db.prepare('INSERT INTO tasks (user_id, title, due_at, reminder_minutes, remind_at, reminded_at) VALUES (1, ?, ?, ?, ?, ?)');
  const iso = (...a) => new Date(...a).toISOString();
  add.run('rappel 1 h avant 14:00', iso(2030, 4, 2, 14, 0), 60, iso(2030, 4, 2, 13, 0), null);
  add.run('sans rappel', iso(2030, 4, 3, 23, 30), null, null, null);
  add.run('rappel tôt le matin', iso(2030, 4, 4, 7, 0), 0, iso(2030, 4, 4, 7, 0), null);
  add.run('ancien, déjà envoyé', iso(2020, 0, 1, 9, 0), 60, iso(2020, 0, 1, 8, 0), iso(2020, 0, 1, 8, 0));
  add.run('ancien, jamais envoyé', iso(2020, 0, 2, 9, 0), 60, iso(2020, 0, 2, 8, 0), null);
  add.run('sans échéance', null, null, null, null);

  MIGRATIONS[9](db);
  const rows = Object.fromEntries(db.prepare('SELECT * FROM tasks').all().map((t) => [t.title, t]));
  assert.equal('reminder_minutes' in rows['sans rappel'], false, 'old column dropped');
  assert.equal(rows['rappel 1 h avant 14:00'].due_at, '2030-05-02');
  assert.equal(rows['rappel 1 h avant 14:00'].reminder_hour, 14);
  assert.equal(rows['rappel 1 h avant 14:00'].remind_at, iso(2030, 4, 2, 14));
  assert.equal(rows['rappel 1 h avant 14:00'].reminded_at, null);
  assert.equal(rows['sans rappel'].due_at, '2030-05-03');
  assert.equal(rows['sans rappel'].reminder_hour, null);
  assert.equal(rows['rappel tôt le matin'].reminder_hour, 8);
  assert.equal(rows['ancien, déjà envoyé'].reminded_at, iso(2020, 0, 1, 8, 0));
  assert.ok(rows['ancien, jamais envoyé'].reminded_at, 'a past reminder is not sent after the upgrade');
  assert.equal(rows['sans échéance'].due_at, null);
});
