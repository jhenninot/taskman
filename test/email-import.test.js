import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loggedIn, setup } from './helpers.js';
import { sampleEml, sampleMsg } from './emailSamples.js';

const drop = (agent, name, body) => agent.post('/api/email-import')
  .set('X-Filename', encodeURIComponent(name)).set('Content-Type', 'application/octet-stream').send(body);

test('email .msg déposé : tâche créée avec titre et notes, PJ choisies et email d\'origine joints', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const mail = (await drop(agent, 'RE Devis.msg', sampleMsg()).expect(201)).body;
  assert.equal(mail.title, 'RE: Devis maintenance 2027');
  assert.equal(mail.format, 'msg');
  assert.match(mail.notes, /<strong>De :<\/strong> Marie Durand/);
  assert.deepEqual(mail.original, { name: 'RE Devis.msg', size: sampleMsg().length });
  assert.deepEqual(mail.attachments.map((a) => [a.index, a.name, a.inline, a.in_notes]), [[0, 'Devis-2027.pdf', false, false], [1, 'image001.png', true, true]]);
  // The picture of the body is already saved and shown in the notes.
  const [, logoId] = /<img src="\/api\/attachments\/(\d+)\/file"/.exec(mail.notes);
  assert.equal((await agent.get(`/api/attachments/${logoId}/file`).expect(200).buffer(true)).body.toString(), 'PNGDATA');

  const task = (await agent.post('/api/tasks').send({ title: mail.title, notes: mail.notes }).expect(201)).body;
  const res = (await agent.post(`/api/email-import/${mail.token}/attach`).send({ task_id: task.id, attachments: [0], original: true }).expect(200)).body;
  assert.equal(res.attachment_ids.length, 2);
  assert.equal(res.images, 1);
  const files = (await agent.get(`/api/attachments?task_id=${task.id}`).expect(200)).body;
  assert.deepEqual(files.map((f) => [f.name, f.mime]).sort(), [['Devis-2027.pdf', 'application/pdf'], ['RE Devis.msg', 'application/vnd.ms-outlook'], ['image001.png', 'image/png']]);
  // The email is consumed: its token no longer works.
  await agent.post(`/api/email-import/${mail.token}/attach`).send({ task_id: task.id, original: true }).expect(404);
  const pdf = files.find((f) => f.name === 'Devis-2027.pdf');
  assert.equal((await agent.get(`/api/attachments/${pdf.id}/file`).expect(200).buffer(true)).body.toString(), '%PDF-1.4 devis');
  assert.match((await agent.get(`/api/tasks/${task.id}`).expect(200)).body.notes, /Bonjour <strong>Julien<\/strong>/);
});

test('images du corps : supprimées si l\'email est abandonné ou joint sans les notes', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM attachments').get().n;
  const first = (await drop(agent, 'a.msg', sampleMsg()).expect(201)).body;
  assert.equal(count(), 1);
  await agent.delete(`/api/email-import/${first.token}`).expect(204);
  assert.equal(count(), 0);
  const task = (await agent.post('/api/tasks').send({ title: 'Existante' }).expect(201)).body;
  const second = (await drop(agent, 'a.msg', sampleMsg()).expect(201)).body;
  await agent.post(`/api/email-import/${second.token}/attach`).send({ task_id: task.id, original: true }).expect(200);
  assert.deepEqual(db.prepare('SELECT name FROM attachments').all().map((a) => a.name), ['a.msg']);
});

test('notes : seules les images des pièces jointes sont gardées', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const html = '<p>a<img src="/api/attachments/12/file" width="16" height="x" onerror="x()"><img src="https://pistage.example/p.gif"><img src="/api/attachments/3/thumb"></p>';
  const task = (await agent.post('/api/tasks').send({ title: 'T', notes: html }).expect(201)).body;
  assert.equal(task.notes, '<p>a<img src="/api/attachments/12/file" alt="" width="16" /></p>');
});

test('email .eml joint à une tâche existante', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const task = (await agent.post('/api/tasks').send({ title: 'Chantier' }).expect(201)).body;
  const mail = (await drop(agent, 'planning.eml', await sampleEml()).expect(201)).body;
  assert.equal(mail.format, 'eml');
  await agent.post(`/api/email-import/${mail.token}/attach`).send({ task_id: task.id, attachments: [], original: true }).expect(200);
  const files = (await agent.get(`/api/attachments?task_id=${task.id}`).expect(200)).body;
  assert.deepEqual(files.map((f) => [f.name, f.mime]), [['planning.eml', 'message/rfc822']]);
});

test('refus : pas un email, tâche d\'un autre compte, jeton d\'un autre compte, index invalide', async () => {
  const { app, db } = setup();
  const julien = await loggedIn(app, db);
  const autre = await loggedIn(app, db, 'autre', 'autre-mot-de-passe');
  assert.match((await drop(julien, 'x.pdf', Buffer.from('%PDF-1.4')).expect(400)).body.error, /pas un email/);
  const mail = (await drop(julien, 'a.msg', sampleMsg()).expect(201)).body;
  const sienne = (await autre.post('/api/tasks').send({ title: 'À lui' }).expect(201)).body;
  const mienne = (await julien.post('/api/tasks').send({ title: 'À moi' }).expect(201)).body;
  await julien.post(`/api/email-import/${mail.token}/attach`).send({ task_id: sienne.id, original: true }).expect(400);
  await autre.post(`/api/email-import/${mail.token}/attach`).send({ task_id: sienne.id, original: true }).expect(404);
  await julien.post(`/api/email-import/${mail.token}/attach`).send({ task_id: mienne.id, attachments: [7] }).expect(400);
  await julien.post('/api/email-import/inconnu/attach').send({ task_id: mienne.id }).expect(404);
  // Sans en-tête X-Filename, un envoi non JSON est refusé (protection contre les formulaires d'autres sites).
  await julien.post('/api/email-import').set('Content-Type', 'text/plain').send('x').expect(415);
});

test('fichier plus gros que la limite des pièces jointes : refusé', async () => {
  const { app, db } = setup({ maxAttachmentBytes: 600 });
  const agent = await loggedIn(app, db);
  assert.match((await drop(agent, 'gros.msg', Buffer.alloc(5000, 1)).expect(413)).body.error, /trop volumineux/);
});

test('aperçu d\'un email joint : page isolée avec en-tête, corps, images et pièces jointes', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const task = (await agent.post('/api/tasks').send({ title: 'T' }).expect(201)).body;
  const mail = (await drop(agent, 'devis.msg', sampleMsg()).expect(201)).body;
  await agent.post(`/api/email-import/${mail.token}/attach`).send({ task_id: task.id, original: true }).expect(200);
  const [msg] = (await agent.get(`/api/attachments?task_id=${task.id}`).expect(200)).body;
  const res = await agent.get(`/api/attachments/${msg.id}/email`).expect(200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.headers['content-security-policy'], /sandbox/);
  assert.doesNotMatch(res.headers['content-security-policy'], /allow-scripts/);
  assert.match(res.text, /<h1>RE: Devis maintenance 2027<\/h1>/);
  assert.match(res.text, /Marie Durand &lt;marie@exemple.fr&gt;/);
  assert.match(res.text, new RegExp(`<img src="/api/attachments/${msg.id}/email/parts/1"`));
  assert.match(res.text, new RegExp(`href="/api/attachments/${msg.id}/email/parts/0\\?download=1"`));
  assert.doesNotMatch(res.text, /<script>alert/);
  const pdf = await agent.get(`/api/attachments/${msg.id}/email/parts/0?download=1`).expect(200).buffer(true);
  assert.match(pdf.headers['content-disposition'], /^attachment; filename="Devis-2027.pdf"/);
  assert.equal(pdf.body.toString(), '%PDF-1.4 devis');
  await agent.get(`/api/attachments/${msg.id}/email/parts/9`).expect(404);
  // Pas un email, ou l'email d'un autre compte : introuvable.
  const autre = await loggedIn(app, db, 'autre', 'autre-mot-de-passe');
  await autre.get(`/api/attachments/${msg.id}/email`).expect(404);
  const txt = (await agent.post('/api/attachments').set('X-Filename', 'a.txt').set('Content-Type', 'text/plain').send('x').expect(201)).body;
  await agent.get(`/api/attachments/${txt.id}/email`).expect(404);
});

test('image ajoutée dans les notes : liée à la tâche à l\'enregistrement (ses propres fichiers seulement)', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const autre = await loggedIn(app, db, 'autre', 'autre-mot-de-passe');
  const upload = (who, name) => who.post('/api/attachments').set('X-Filename', name).set('Content-Type', 'image/png').send(Buffer.from('PNG'));
  const mine = (await upload(agent, 'capture.png').expect(201)).body;
  const theirs = (await upload(autre, 'secret.png').expect(201)).body;
  const notes = `<p>Voir <img src="/api/attachments/${mine.id}/file"> et <img src="/api/attachments/${theirs.id}/file"></p>`;
  const task = (await agent.post('/api/tasks').send({ title: 'Avec image', notes }).expect(201)).body;
  assert.equal(task.attachment_count, 1);
  const other = (await agent.post('/api/tasks').send({ title: 'Autre' }).expect(201)).body;
  assert.equal((await agent.patch(`/api/tasks/${other.id}`).send({ notes }).expect(200)).body.attachment_count, 1);
});

test('les identifiants de pièces jointes ne sont jamais réutilisés', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const up = (n) => agent.post('/api/attachments').set('X-Filename', n).set('Content-Type', 'image/png').send(Buffer.from('PNG'));
  const a = (await up('a.png').expect(201)).body;
  await agent.delete(`/api/attachments/${a.id}`).expect(204);
  const b = (await up('b.png').expect(201)).body;
  assert.ok(b.id > a.id);
});
