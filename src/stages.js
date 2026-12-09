import { DEFAULT_STAGES } from './db.js';
import { badRequest, notFound, parseId, requiredTitle } from './validate.js';

/** Stage helpers shared by the project and task routes. */
export function stageStore(db) {
  const listStmt = db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM tasks t WHERE t.stage_id = s.id) AS task_count
    FROM stages s WHERE s.project_id = ? ORDER BY s.position`);
  const byKind = db.prepare('SELECT * FROM stages WHERE project_id = ? AND kind = ?');
  const getStmt = db.prepare('SELECT * FROM stages WHERE id = ? AND project_id = ?');
  const insert = db.prepare('INSERT INTO stages (project_id, name, kind, position) VALUES (?, ?, ?, ?)');
  const setPos = db.prepare('UPDATE stages SET position = ? WHERE id = ?');
  const lastTaskPos = db.prepare('SELECT MAX(position) AS p FROM tasks WHERE stage_id = ?');

  const list = (projectId) => listStmt.all(projectId);

  /** Writes positions 0..n-1 following the given order: todo first, done last. */
  const renumber = (ordered) => ordered.forEach((s, i) => setPos.run(i, s.id));

  return {
    list,
    get(projectId, stageId) {
      const stage = getStmt.get(parseId(stageId), projectId);
      if (!stage) throw notFound('Étape introuvable.');
      return stage;
    },
    todo: (projectId) => byKind.get(projectId, 'todo'),
    done: (projectId) => byKind.get(projectId, 'done'),
    nextTaskPosition: (stageId) => (lastTaskPos.get(stageId).p ?? 0) + 1,

    createDefaults(projectId) {
      DEFAULT_STAGES.forEach((s, i) => insert.run(projectId, s.name, s.kind, i));
    },

    /** Adds a middle stage just before the done stage. */
    add: db.transaction((projectId, rawName) => {
      const name = requiredTitle(rawName, 'name', 100);
      const stages = list(projectId);
      const info = insert.run(projectId, name, 'middle', stages.length);
      const created = { id: info.lastInsertRowid };
      renumber([...stages.slice(0, -1), created, stages.at(-1)]);
      return created.id;
    }),

    rename(stage, rawName) {
      if (stage.kind !== 'middle') throw badRequest('Les étapes Todo et Terminé ne sont pas modifiables.');
      db.prepare('UPDATE stages SET name = ? WHERE id = ?').run(requiredTitle(rawName, 'name', 100), stage.id);
    },

    /** ids: every middle stage id of the project, in the wanted order. */
    reorder: db.transaction((projectId, ids) => {
      const stages = list(projectId);
      const middles = stages.filter((s) => s.kind === 'middle');
      if (!Array.isArray(ids) || ids.length !== middles.length
        || new Set(ids).size !== ids.length || !ids.every((id) => middles.some((s) => s.id === id))) {
        throw badRequest('« ids » doit lister toutes les étapes intermédiaires du projet.');
      }
      renumber([stages[0], ...ids.map((id) => ({ id })), stages.at(-1)]);
    }),

    /** Deletes a middle stage; its tasks go to the end of the previous stage. Returns the moved count. */
    remove: db.transaction((projectId, stage) => {
      if (stage.kind !== 'middle') throw badRequest('Les étapes Todo et Terminé ne peuvent pas être supprimées.');
      const stages = list(projectId);
      const target = stages[stages.findIndex((s) => s.id === stage.id) - 1];
      const tasks = db.prepare('SELECT id FROM tasks WHERE stage_id = ? ORDER BY position').all(stage.id);
      let pos = (lastTaskPos.get(target.id).p ?? 0);
      const move = db.prepare('UPDATE tasks SET stage_id = ?, position = ? WHERE id = ?');
      for (const t of tasks) move.run(target.id, ++pos, t.id);
      db.prepare('DELETE FROM stages WHERE id = ?').run(stage.id);
      renumber(stages.filter((s) => s.id !== stage.id));
      return tasks.length;
    }),
  };
}
