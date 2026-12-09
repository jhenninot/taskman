import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isWebUrl, normalizeServer, originPattern, quoteToHtml } from '../extension/lib/api.js';

const dir = new URL('../extension/', import.meta.url);

test('extension : manifest MV3 et fichiers référencés présents', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.json', dir)));
  assert.equal(m.manifest_version, 3);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  const files = [m.action.default_popup, m.background.service_worker, m.options_ui.page,
    ...Object.values(m.icons), ...Object.values(m.action.default_icon)];
  for (const f of files) assert.ok(existsSync(new URL(f, dir)), `${f} manquant`);
  assert.deepEqual(m.host_permissions, undefined, 'accès au serveur demandé à l\'exécution seulement');
});

test('extension : adresse du serveur normalisée', () => {
  assert.equal(normalizeServer('taskman.example.fr/'), 'https://taskman.example.fr');
  assert.equal(normalizeServer(' http://192.168.1.10:3010// '), 'http://192.168.1.10:3010');
  assert.equal(normalizeServer('https://ex.fr/taskman/'), 'https://ex.fr/taskman');
  assert.equal(normalizeServer('ftp://ex.fr'), null);
  assert.equal(normalizeServer(''), null);
  assert.equal(originPattern('https://ex.fr/taskman'), 'https://ex.fr/*');
});

test('extension : sélection convertie en citation HTML échappée', () => {
  assert.equal(quoteToHtml(''), '');
  assert.equal(quoteToHtml('a <b>\nc\n\n d'), '<blockquote><p>a &lt;b&gt;<br>c</p><p>d</p></blockquote>');
  assert.ok(isWebUrl('https://x') && !isWebUrl('chrome://extensions'));
});
