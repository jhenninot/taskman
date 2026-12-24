import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitUrls } from '../client/src/links.js';

const hrefs = (text) => splitUrls(text).filter((p) => p.href).map((p) => p.href);

test('splitUrls repère les adresses sans la ponctuation qui les suit', () => {
  assert.deepEqual(splitUrls('Voir https://jira.exemple.fr/browse/BBA-12.'), [
    { text: 'Voir ' }, { text: 'https://jira.exemple.fr/browse/BBA-12', href: 'https://jira.exemple.fr/browse/BBA-12' }, { text: '.' },
  ]);
  assert.deepEqual(hrefs('(https://a.fr/x) et https://fr.wikipedia.org/wiki/Gravel_(sport), puis <https://b.fr>'),
    ['https://a.fr/x', 'https://fr.wikipedia.org/wiki/Gravel_(sport)', 'https://b.fr']);
});

test('splitUrls laisse le reste du texte intact', () => {
  assert.deepEqual(splitUrls('javascript:alert(1) et https://'), [{ text: 'javascript:alert(1) et https://' }]);
  const text = 'a https://a.fr, b http://b.fr/?q=1! c';
  assert.equal(splitUrls(text).map((p) => p.text).join(''), text);
});
