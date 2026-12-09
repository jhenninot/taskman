import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import sharp from 'sharp';
import request from 'supertest';
import { cleanFileName, contentDisposition, detectMime, kindOf, servedAs } from '../src/attachments.js';
import { loggedIn, setup } from './helpers.js';

const upload = (agent, name, body, type = 'application/octet-stream', query = '') => agent.post(`/api/attachments${query}`)
  .set('Content-Type', type).set('X-Filename', encodeURIComponent(name)).send(body);

test('helpers : nom, type, catégorie, affichage', () => {
  assert.equal(cleanFileName('../../etc/passwd'), 'passwd');
  assert.equal(cleanFileName('C:\\Users\\a\\photo.jpg'), 'photo.jpg');
  assert.equal(cleanFileName(''), 'fichier');
  assert.equal(cleanFileName(`${'a'.repeat(300)}.pdf`).length, 200);
  assert.equal(detectMime('a.PDF', 'application/octet-stream'), 'application/pdf');
  assert.equal(detectMime('a.bin', ''), 'application/octet-stream');
  assert.equal(kindOf('image/heic'), 'image');
  assert.equal(kindOf('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), 'doc');
  assert.equal(kindOf('application/zip'), 'other');
  assert.deepEqual(servedAs('text/html'), { type: 'text/html', inline: false });
  assert.deepEqual(servedAs('image/svg+xml'), { type: 'image/svg+xml', inline: false });
  assert.equal(servedAs('text/csv').type, 'text/plain; charset=utf-8');
  assert.match(contentDisposition('été 2026.pdf', true), /^inline; filename="ete 2026.pdf"; filename\*=UTF-8''%C3%A9t%C3%A9%202026.pdf$/);
});

test('envoi, vignette, liaison à plusieurs tâches, bibliothèque filtrée', async () => {
  const dir = fs.mkdtempSync('/tmp/tm-att-');
  const { app, db } = setup({ attachmentsDir: dir });
  const agent = await loggedIn(app, db);
  const client = (await agent.post('/api/clients').send({ name: 'BBA' }).expect(201)).body;
  const proj = (await agent.post('/api/projects').send({ name: 'Boulot', client_id: client.id }).expect(201)).body;
  const t1 = (await agent.post('/api/tasks').send({ title: 'Corriger export PDF', project_id: proj.id }).expect(201)).body;
  const t2 = (await agent.post('/api/tasks').send({ title: 'Recette v4.2' }).expect(201)).body;

  const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2563eb' } }).png().toBuffer();
  const img = (await upload(agent, 'capture erreur.png', png, 'image/png', `?task_id=${t1.id}`).expect(201)).body;
  assert.equal(img.kind, 'image');
  assert.equal(img.has_thumb, true);
  assert.equal(img.width, 1200);
  assert.deepEqual(img.tasks.map((t) => t.id), [t1.id]);
  const thumb = await agent.get(`/api/attachments/${img.id}/thumb`).expect(200).buffer(true);
  assert.equal(thumb.headers['content-type'], 'image/webp');
  assert.equal((await sharp(thumb.body).metadata()).width, 480);

  const pdf = (await upload(agent, 'facture.pdf', Buffer.from('%PDF-1.4 test'), 'application/pdf').expect(201)).body;
  assert.equal(pdf.kind, 'pdf');
  assert.equal(pdf.has_thumb, false);
  await agent.put(`/api/attachments/${pdf.id}/tasks/${t1.id}`).expect(200);
  const both = (await agent.put(`/api/attachments/${pdf.id}/tasks/${t2.id}`).expect(200)).body;
  assert.equal(both.tasks.length, 2);

  const zip = (await upload(agent, 'traces.zip', Buffer.from('PK..'), 'application/zip').expect(201)).body;

  const task = (await agent.get(`/api/tasks/${t1.id}`).expect(200)).body;
  assert.equal(task.attachment_count, 2);
  assert.equal((await agent.get('/api/tasks').expect(200)).body.find((t) => t.id === t2.id).attachment_count, 1);

  const names = async (qs) => (await agent.get(`/api/attachments${qs}`).expect(200)).body.map((a) => a.name).sort();
  assert.deepEqual(await names(''), ['capture erreur.png', 'facture.pdf', 'traces.zip']);
  assert.deepEqual(await names('?kind=pdf'), ['facture.pdf']);
  assert.deepEqual(await names(`?task_id=${t1.id}`), ['capture erreur.png', 'facture.pdf']);
  assert.deepEqual(await names(`?client_id=${client.id}`), ['capture erreur.png', 'facture.pdf']);
  assert.deepEqual(await names('?project_id=none'), ['facture.pdf']);
  assert.deepEqual(await names('?unlinked=1'), ['traces.zip']);
  assert.deepEqual(await names('?q=recette'), ['facture.pdf'], 'recherche sur le titre de la tâche liée');
  assert.deepEqual(await names('?q=CAPTURE'), ['capture erreur.png']);

  const stats = (await agent.get('/api/attachments/stats').expect(200)).body;
  assert.equal(stats.count, 3);
  assert.equal(stats.kinds.image, 1);
  assert.equal(stats.unlinked, 1);

  // Unlink keeps the file; deleting the task keeps it too.
  await agent.delete(`/api/attachments/${pdf.id}/tasks/${t2.id}`).expect(200);
  await agent.delete(`/api/tasks/${t1.id}`).expect(204);
  assert.deepEqual(await names('?unlinked=1'), ['capture erreur.png', 'facture.pdf', 'traces.zip']);

  // Rename, then delete removes the files on disk.
  assert.equal((await agent.patch(`/api/attachments/${img.id}`).send({ name: 'a/b.png' }).expect(200)).body.name, 'b.png');
  assert.equal(fs.readdirSync(dir).length, 4, '3 fichiers + dossier thumbs');
  await agent.delete(`/api/attachments/${img.id}`).expect(204);
  assert.equal(fs.readdirSync(dir).length, 3);
  assert.equal(fs.readdirSync(`${dir}/thumbs`).length, 0);
  await agent.get(`/api/attachments/${zip.id}/file`).expect(200);
});

test('fichiers servis : en-têtes sûrs, téléchargement, lien signé', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const html = (await upload(agent, 'page.html', Buffer.from('<script>alert(1)</script>'), 'text/html').expect(201)).body;
  let res = await agent.get(`/api/attachments/${html.id}/file`).expect(200);
  assert.match(res.headers['content-disposition'], /^attachment;/);
  assert.match(res.headers['content-security-policy'], /sandbox/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');

  const log = (await upload(agent, 'worker.log', Buffer.from('ligne 1\n'), 'application/octet-stream').expect(201)).body;
  assert.equal(log.mime, 'text/plain');
  res = await agent.get(`/api/attachments/${log.id}/file`).expect(200);
  assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8');
  assert.match(res.headers['content-disposition'], /^inline;/);
  res = await agent.get(`/api/attachments/${log.id}/file?download=1`).expect(200);
  assert.match(res.headers['content-disposition'], /^attachment;/);

  const { url } = (await agent.get(`/api/attachments/${log.id}/link`).expect(200)).body;
  assert.equal((await request(app).get(url).expect(200)).text, 'ligne 1\n');
  await request(app).get(url.replace(/\/(\d+)\/([^/]+)\/worker/, '/$1/x$2/worker')).expect(404);
  await request(app).get(`/api/attachments/${log.id}/file`).expect(401);
});

test('limites et isolation entre comptes', async () => {
  const { app, db } = setup({ maxAttachmentBytes: 1024 });
  const a = await loggedIn(app, db);
  await upload(a, 'gros.bin', Buffer.alloc(2048)).expect(413);
  await upload(a, 'vide.txt', Buffer.alloc(0), 'text/plain').expect(400);
  await a.post('/api/attachments').set('Content-Type', 'text/plain').send('x').expect(415);
  await upload(a, 'x.txt', 'x', 'text/plain', '?task_id=999').expect(400);
  const mine = (await upload(a, 'ok.txt', 'ok', 'text/plain').expect(201)).body;

  const b = await loggedIn(app, db, 'autre', 'motdepasse-solide');
  await b.get(`/api/attachments/${mine.id}`).expect(404);
  await b.get(`/api/attachments/${mine.id}/file`).expect(404);
  assert.equal((await b.get('/api/attachments').expect(200)).body.length, 0);
  const bt = (await b.post('/api/tasks').send({ title: 'B' }).expect(201)).body;
  const at = (await a.post('/api/tasks').send({ title: 'A' }).expect(201)).body;
  await a.put(`/api/attachments/${mine.id}/tasks/${bt.id}`).expect(400);
  await a.put(`/api/attachments/${mine.id}/tasks/${at.id}`).expect(200);
});

test('saveBuffer : fichier créé côté serveur et lié à une tâche', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const task = (await agent.post('/api/tasks').send({ title: 'Mail client' }).expect(201)).body;
  const userId = db.prepare('SELECT id FROM users').get().id;
  const id = await app.locals.attachments.saveBuffer({ userId, buffer: Buffer.from('From: a'), name: 'mail.eml', mime: '', taskId: task.id });
  const a = (await agent.get(`/api/attachments/${id}`).expect(200)).body;
  assert.equal(a.mime, 'message/rfc822');
  assert.deepEqual(a.tasks.map((t) => t.id), [task.id]);
  await assert.rejects(app.locals.attachments.saveBuffer({ userId, buffer: Buffer.alloc(0), name: 'x' }), /vide/);
});

test('PDF affiché sans CSP (visionneuse du navigateur), téléchargé avec', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const pdf = (await upload(agent, 'f.pdf', Buffer.from('%PDF-1.4'), 'application/pdf').expect(201)).body;
  let res = await agent.get(`/api/attachments/${pdf.id}/file`).expect(200);
  assert.equal(res.headers['content-security-policy'], undefined);
  assert.equal(res.headers['content-type'], 'application/pdf');
  res = await agent.get(`/api/attachments/${pdf.id}/file?download=1`).expect(200);
  assert.match(res.headers['content-security-policy'], /sandbox/);
});

test('actions en lot : lier, délier, supprimer, zip', async () => {
  const dir = fs.mkdtempSync('/tmp/tm-bulk-');
  const { app, db } = setup({ attachmentsDir: dir });
  const agent = await loggedIn(app, db);
  const t = (await agent.post('/api/tasks').send({ title: 'T' }).expect(201)).body;
  const a = (await upload(agent, 'a.txt', 'AAA', 'text/plain').expect(201)).body;
  const b = (await upload(agent, 'a.txt', 'BBBB', 'text/plain').expect(201)).body;
  const c = (await upload(agent, 'c.bin', 'C', 'application/octet-stream').expect(201)).body;

  await agent.post('/api/attachments/bulk').send({ action: 'link', ids: [a.id, b.id], task_id: t.id }).expect(200);
  assert.equal((await agent.get(`/api/tasks/${t.id}`)).body.attachment_count, 2);
  await agent.post('/api/attachments/bulk').send({ action: 'unlink', ids: [a.id] }).expect(200);
  assert.equal((await agent.get(`/api/tasks/${t.id}`)).body.attachment_count, 1);
  await agent.post('/api/attachments/bulk').send({ action: 'unlink', ids: [b.id], task_id: t.id }).expect(200);
  assert.equal((await agent.get(`/api/tasks/${t.id}`)).body.attachment_count, 0);
  await agent.post('/api/attachments/bulk').send({ action: 'link', ids: [a.id], task_id: 9999 }).expect(400);
  await agent.post('/api/attachments/bulk').send({ action: 'nope', ids: [a.id] }).expect(400);
  await agent.post('/api/attachments/bulk').send({ action: 'delete', ids: [] }).expect(400);

  // Zip: stored entries, duplicate names made unique, readable by unzip.
  const zip = await agent.get(`/api/attachments/zip?ids=${a.id},${b.id},${c.id}`).buffer(true)
    .parse((res, cb) => { const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
  assert.equal(zip.headers['content-type'], 'application/zip');
  fs.writeFileSync(`${dir}/out.zip`, zip.body);
  const { execFileSync } = await import('node:child_process');
  const listing = execFileSync('unzip', ['-l', `${dir}/out.zip`]).toString();
  assert.match(listing, /a\.txt/);
  assert.match(listing, /a \(2\)\.txt/);
  assert.match(listing, /c\.bin/);
  assert.equal(execFileSync('unzip', ['-p', `${dir}/out.zip`, 'a (2).txt']).toString(), 'BBBB');

  // Other users' ids are refused.
  const other = await loggedIn(app, db, 'autre', 'motdepasse-solide');
  await other.post('/api/attachments/bulk').send({ action: 'delete', ids: [a.id] }).expect(404);
  await other.get(`/api/attachments/zip?ids=${a.id}`).expect(404);

  await agent.post('/api/attachments/bulk').send({ action: 'delete', ids: [a.id, c.id] }).expect(200);
  assert.deepEqual((await agent.get('/api/attachments')).body.map((x) => x.id), [b.id]);
});

test('doublons : détection et fusion (le plus ancien garde tous les liens)', async () => {
  const { app, db } = setup();
  const agent = await loggedIn(app, db);
  const t1 = (await agent.post('/api/tasks').send({ title: 'Mail 1' }).expect(201)).body;
  const t2 = (await agent.post('/api/tasks').send({ title: 'Mail 2' }).expect(201)).body;
  const first = (await upload(agent, 'image001.png', 'LOGO', 'image/png', `?task_id=${t1.id}`).expect(201)).body;
  const second = (await upload(agent, 'image001.png', 'LOGO', 'image/png', `?task_id=${t2.id}`).expect(201)).body;
  const third = (await upload(agent, 'copie.png', 'LOGO', 'image/png').expect(201)).body;
  await upload(agent, 'autre.png', 'AUTRE', 'image/png').expect(201);
  assert.equal(first.sha256, second.sha256);

  assert.equal((await agent.get('/api/attachments/stats')).body.duplicates, 2);
  const dups = (await agent.get('/api/attachments?duplicates=1')).body.map((a) => a.id);
  assert.deepEqual(dups, [first.id, second.id, third.id]);

  assert.equal((await agent.post('/api/attachments/bulk').send({ action: 'merge' }).expect(200)).body.count, 2);
  const left = (await agent.get('/api/attachments')).body;
  assert.equal(left.length, 2);
  const kept = left.find((a) => a.id === first.id);
  assert.deepEqual(kept.tasks.map((t) => t.id).sort(), [t1.id, t2.id].sort());
  assert.equal((await agent.get('/api/attachments/stats')).body.duplicates, 0);
});

test('empreinte calculée au démarrage pour les fichiers existants', async () => {
  const dir = fs.mkdtempSync('/tmp/tm-hash-');
  const first = setup({ attachmentsDir: dir });
  const agent = await loggedIn(first.app, first.db);
  const a = (await upload(agent, 'x.txt', 'hello', 'text/plain').expect(201)).body;
  first.db.prepare('UPDATE attachments SET sha256 = NULL').run();
  const { createApp } = await import('../src/app.js');
  const app2 = createApp(first.db, { attachmentsDir: dir, secureCookies: false });
  await app2.locals.attachments.hashed;
  assert.equal(first.db.prepare('SELECT sha256 FROM attachments WHERE id = ?').get(a.id).sha256,
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
});
