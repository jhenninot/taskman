import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractUrl, isNative, sharedTaskDraft } from '../client/src/native.js';

test('Partager Android : le lien devient le lien de la tâche, le reste le titre', () => {
  assert.deepEqual(
    sharedTaskDraft('BBAPTN-123 Corriger l’export https://jira.exemple.fr/browse/BBAPTN-123'),
    { title: 'BBAPTN-123 Corriger l’export', link: 'https://jira.exemple.fr/browse/BBAPTN-123' },
  );
});

test('Partager Android : le sujet sert de titre quand il est fourni', () => {
  assert.deepEqual(
    sharedTaskDraft('https://exemple.fr/article', 'Un article'),
    { title: 'Un article', link: 'https://exemple.fr/article' },
  );
});

test('Partager Android : texte sans lien', () => {
  assert.deepEqual(sharedTaskDraft('Acheter du pain'), { title: 'Acheter du pain', link: '' });
  assert.equal(extractUrl('voir http://a.fr/x?y=1 merci'), 'http://a.fr/x?y=1');
});

test('Hors application Android, le pont natif est inactif', () => {
  globalThis.window = {};
  assert.equal(isNative(), false);
  delete globalThis.window;
});
