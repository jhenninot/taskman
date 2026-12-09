import assert from 'node:assert/strict';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { MIGRATIONS, openDb } from '../src/db.js';
import { normalizeLink, plainTextToHtml, sanitizeNotes } from '../src/richtext.js';
import { loggedIn, setup } from './helpers.js';

test('sanitizeNotes keeps formatting and strips anything dangerous', () => {
  assert.equal(sanitizeNotes('<p><strong>Gras</strong> <em>it</em></p><ul><li>a</li></ul>'),
    '<p><strong>Gras</strong> <em>it</em></p><ul><li>a</li></ul>');
  assert.equal(sanitizeNotes('<p onclick="x()">a<script>alert(1)</script></p><img src=x onerror=alert(1)>'), '<p>a</p>');
  assert.equal(sanitizeNotes('<a href="javascript:alert(1)">x</a>'), '<a target="_blank" rel="noopener noreferrer nofollow">x</a>');
  assert.equal(sanitizeNotes('<a href="https://jira.example.com/browse/ABC-1" target="_self">t</a>'),
    '<a href="https://jira.example.com/browse/ABC-1" target="_blank" rel="noopener noreferrer nofollow">t</a>');
  assert.equal(sanitizeNotes('<p style="color:red" class="x">a</p>'), '<p>a</p>');
  assert.equal(sanitizeNotes('<p></p>'), '');
});

test('plainTextToHtml turns old notes into escaped paragraphs', () => {
  assert.equal(plainTextToHtml('Ligne 1\nLigne <2>\n\nAutre & fin'), '<p>Ligne 1<br>Ligne &lt;2&gt;</p><p>Autre &amp; fin</p>');
  assert.equal(plainTextToHtml('  '), '');
});

test('normalizeLink accepts only http(s) URLs', () => {
  assert.equal(normalizeLink(' https://jira.example.com/browse/ABC-12 '), 'https://jira.example.com/browse/ABC-12');
  assert.equal(normalizeLink(''), '');
  assert.equal(normalizeLink('javascript:alert(1)'), null);
  assert.equal(normalizeLink('jira/ABC-1'), null);
});

test('migration v4 converts existing plain-text notes and adds the link column', () => {
  const db = new Database(':memory:');
  const NOTES_MIGRATION = 3;
  for (let v = 0; v < NOTES_MIGRATION; v++) db.exec(MIGRATIONS[v]);
  db.prepare("INSERT INTO users (username, password_hash) VALUES ('j', 'x')").run();
  db.prepare("INSERT INTO tasks (user_id, title, notes) VALUES (1, 'a', 'Acheter <vis>\nM6'), (1, 'b', '')").run();
  MIGRATIONS[NOTES_MIGRATION](db);
  const rows = db.prepare('SELECT title, notes, link FROM tasks ORDER BY id').all();
  assert.deepEqual(rows, [
    { title: 'a', notes: '<p>Acheter &lt;vis&gt;<br>M6</p>', link: '' },
    { title: 'b', notes: '', link: '' },
  ]);
  assert.equal(openDb(':memory:').pragma('user_version', { simple: true }), MIGRATIONS.length);
});

test('tasks API sanitizes notes and validates the link', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const { body: t } = await agent.post('/api/tasks').send({
    title: 'Ticket', notes: '<p>Voir <strong>vite</strong><script>x</script></p>', link: 'https://jira.example.com/browse/BBA-42',
  }).expect(201);
  assert.equal(t.notes, '<p>Voir <strong>vite</strong></p>');
  assert.equal(t.link, 'https://jira.example.com/browse/BBA-42');
  await agent.post('/api/tasks').send({ title: 'x', link: 'javascript:alert(1)' }).expect(400);
  await agent.patch(`/api/tasks/${t.id}`).send({ link: 'ftp://x' }).expect(400);
  const { body: cleared } = await agent.patch(`/api/tasks/${t.id}`).send({ link: '', notes: '<p></p>' }).expect(200);
  assert.equal(cleared.link, '');
  assert.equal(cleared.notes, '');
});
