import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { compareVersions, latestAndroidRelease } from '../src/routes/app.js';
import { loggedIn, setup } from './helpers.js';

const releases = [
  { tag_name: 'app-v1.2.0', html_url: 'h120', assets: [{ name: 'taskman-1.2.0.apk', browser_download_url: 'https://github.com/x/1.2.0.apk' }] },
  { tag_name: 'app-v1.10.0', html_url: 'h1100', assets: [{ name: 'taskman-1.10.0.apk', browser_download_url: 'https://github.com/x/1.10.0.apk' }] },
  { tag_name: 'app-v2.0.0', draft: true, assets: [{ name: 'a.apk', browser_download_url: 'draft' }] },
  { tag_name: 'v3.0.0', assets: [{ name: 'a.apk', browser_download_url: 'other' }] },
  { tag_name: 'app-v1.11.0', assets: [] },
];

test('compareVersions compare numériquement', () => {
  assert.equal(compareVersions('1.10.0', '1.9.3'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('0.9.9', '1.0.0'), -1);
});

test('latestAndroidRelease ignore brouillons, autres tags et releases sans APK', () => {
  const r = latestAndroidRelease(releases);
  assert.equal(r.version, '1.10.0');
  assert.equal(r.apkUrl, 'https://github.com/x/1.10.0.apk');
  assert.equal(latestAndroidRelease([]), null);
});

test('GET /api/app/android renvoie la dernière APK et redirige le téléchargement', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => releases }; };
  const { app, db } = setup({ fetchImpl });
  await request(app).get('/api/app/android').expect(401);
  const agent = await loggedIn(app, db);
  const res = await agent.get('/api/app/android').expect(200);
  assert.equal(res.body.version, '1.10.0');
  const dl = await agent.get('/api/app/android.apk').expect(302);
  assert.equal(dl.headers.location, 'https://github.com/x/1.10.0.apk');
  assert.equal(calls, 1, 'réponse GitHub mise en cache');
});

test('GET /api/app/android : 404 sans release, 502 si GitHub ne répond pas', async () => {
  const empty = setup({ fetchImpl: async () => ({ ok: true, json: async () => [] }) });
  await (await loggedIn(empty.app, empty.db)).get('/api/app/android').expect(404);
  const down = setup({ fetchImpl: async () => { throw new Error('réseau'); } });
  await (await loggedIn(down.app, down.db)).get('/api/app/android').expect(502);
});

test('GET /api/app/extension : dernière extension Chrome (tag ext-v, zip)', async () => {
  const list = [
    ...releases,
    { tag_name: 'ext-v1.0.0', html_url: 'e100', assets: [{ name: 'taskman-extension-1.0.0.zip', browser_download_url: 'https://github.com/x/ext-1.0.0.zip' }] },
    { tag_name: 'ext-v1.1.0', html_url: 'e110', assets: [{ name: 'taskman-extension-1.1.0.zip', browser_download_url: 'https://github.com/x/ext-1.1.0.zip' }] },
    { tag_name: 'ext-v2.0.0', prerelease: true, assets: [{ name: 'x.zip', browser_download_url: 'pre' }] },
  ];
  const { app, db } = setup({ fetchImpl: async () => ({ ok: true, json: async () => list }) });
  const agent = await loggedIn(app, db);
  assert.equal((await agent.get('/api/app/extension').expect(200)).body.version, '1.1.0');
  assert.equal((await agent.get('/api/app/extension.zip').expect(302)).headers.location, 'https://github.com/x/ext-1.1.0.zip');
  assert.equal((await agent.get('/api/app/android').expect(200)).body.version, '1.10.0', 'Android ignore les tags ext-v');
  const none = setup({ fetchImpl: async () => ({ ok: true, json: async () => releases }) });
  await (await loggedIn(none.app, none.db)).get('/api/app/extension').expect(404);
});
