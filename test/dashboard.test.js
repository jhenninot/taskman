import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucket, summarize } from '../client/src/dashboard.js';

const now = new Date(2026, 11, 9, 12, 0); // mercredi 9 déc. 2026, 12:00
const at = (d, h = 18) => new Date(2026, 11, d, h, 0).toISOString();

test('bucket classe les tâches par échéance', () => {
  assert.equal(bucket({ due_at: at(8) }, now), 'late');
  assert.equal(bucket({ due_at: at(9, 10) }, now), 'late');
  assert.equal(bucket({ due_at: at(9, 18) }, now), 'today');
  assert.equal(bucket({ due_at: at(10) }, now), 'week');
  assert.equal(bucket({ due_at: at(16) }, now), 'week');
  assert.equal(bucket({ due_at: at(17) }, now), 'later');
  assert.equal(bucket({ due_at: null }, now), 'none');
});

test('summarize calcule compteurs, avancement par étape et prochaine échéance', () => {
  const projects = [{
    id: 1, name: 'Maison', color: '#f97316',
    stages: [
      { id: 10, name: 'Todo', kind: 'todo', task_count: 2 },
      { id: 11, name: 'En cours', kind: 'middle', task_count: 1 },
      { id: 12, name: 'Terminé', kind: 'done', task_count: 1 },
    ],
  }];
  const tasks = [
    { id: 1, project_id: 1, done: false, due_at: at(8) },
    { id: 2, project_id: 1, done: false, due_at: at(11) },
    { id: 3, project_id: 1, done: false, due_at: null },
    { id: 4, project_id: 1, done: true, due_at: at(7) },
    { id: 5, project_id: null, done: false, due_at: at(9) },
    { id: 6, project_id: null, done: false, due_at: null },
    { id: 7, project_id: null, done: true, due_at: null },
  ];
  const s = summarize(projects, tasks, now);
  assert.deepEqual(s.counts, { late: 1, today: 1, week: 1, inbox: 2 });
  assert.deepEqual(s.inbox.map((t) => t.id), [5, 6]);
  const [card] = s.projectCards;
  assert.equal(card.total, 4);
  assert.equal(card.percent, 25);
  assert.equal(card.open, 3);
  assert.equal(card.inProgress, 1);
  assert.equal(card.late, 1);
  assert.equal(card.next.id, 1);
  assert.deepEqual(s.buckets.none.map((t) => t.id), [3, 6]);
});

test('un projet sans tâche affiche 0 %', () => {
  const s = summarize([{ id: 1, name: 'Vide', color: '#000', stages: [] }], [], now);
  assert.equal(s.projectCards[0].percent, 0);
  assert.equal(s.projectCards[0].next, null);
});

test('summarize : listes du tableau de bord triées par priorité décroissante puis échéance', () => {
  const now = new Date('2030-01-10T08:00:00Z');
  const tasks = [
    { id: 1, title: 'basse tôt', priority: 'low', due_at: '2030-01-10T09:00:00Z', project_id: null },
    { id: 2, title: 'immédiate', priority: 'urgent', due_at: '2030-01-10T18:00:00Z', project_id: null },
    { id: 3, title: 'moyenne', due_at: '2030-01-10T10:00:00Z', project_id: null },
    { id: 4, title: 'haute', priority: 'high', due_at: '2030-01-10T20:00:00Z', project_id: null },
    { id: 5, title: 'haute sans date', priority: 'high', project_id: null },
  ];
  const s = summarize([], tasks, now);
  assert.deepEqual(s.buckets.today.map((t) => t.title), ['immédiate', 'haute', 'moyenne', 'basse tôt']);
  assert.deepEqual(s.inbox.map((t) => t.title), ['immédiate', 'haute', 'haute sans date', 'moyenne', 'basse tôt']);
});

test('stageOf donne l’étape d’une tâche, sa position et sa couleur', async () => {
  const { stageOf } = await import('../client/src/dashboard.js');
  const project = { color: '#2563eb', stages: [{ id: 1, name: 'Todo', kind: 'todo' }, { id: 2, name: 'En cours', kind: 'middle' }, { id: 3, name: 'Terminé', kind: 'done' }] };
  const s = stageOf({ stage_id: 2 }, project);
  assert.deepEqual({ name: s.name, kind: s.kind, index: s.index, total: s.total }, { name: 'En cours', kind: 'middle', index: 1, total: 3 });
  assert.equal(stageOf({ stage_id: 3 }, project).color, '#22c55e');
  assert.equal(stageOf({ stage_id: null }, project), null);
  assert.equal(stageOf({ stage_id: 2 }, null), null);
});
