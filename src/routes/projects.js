import { Router } from 'express';
import { stageStore } from '../stages.js';
import { optionalClientId } from './clients.js';
import { badRequest, notFound, optionalColor, parseId, requiredTitle } from '../validate.js';

export function projectRoutes(db) {
  const router = Router();
  const stages = stageStore(db);
  const withStages = (p) => ({ ...p, stages: stages.list(p.id) });

  const list = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.done = 0) AS open_count
    FROM projects p WHERE p.user_id = ? ORDER BY p.name COLLATE NOCASE`);
  const get = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?');

  const findOwned = (req) => {
    const project = get.get(parseId(req.params.id), req.user.id);
    if (!project) throw notFound('Projet introuvable.');
    return project;
  };

  router.get('/', (req, res) => {
    res.json(list.all(req.user.id).map(withStages));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredTitle(body.name, 'name', 200);
    const color = optionalColor(body, 'color') ?? '#2563eb';
    const clientId = optionalClientId(db, body, req.user.id) ?? null;
    const id = db.transaction(() => {
      const info = db.prepare('INSERT INTO projects (user_id, name, color, client_id) VALUES (?, ?, ?, ?)').run(req.user.id, name, color, clientId);
      stages.createDefaults(info.lastInsertRowid);
      return info.lastInsertRowid;
    })();
    res.status(201).json(withStages(get.get(id, req.user.id)));
  });

  router.patch('/:id', (req, res) => {
    const project = findOwned(req);
    const body = req.body ?? {};
    const name = 'name' in body ? requiredTitle(body.name, 'name', 200) : project.name;
    const color = optionalColor(body, 'color') ?? project.color;
    const clientId = optionalClientId(db, body, req.user.id);
    db.prepare('UPDATE projects SET name = ?, color = ?, client_id = ? WHERE id = ?')
      .run(name, color, clientId === undefined ? project.client_id : clientId, project.id);
    res.json(withStages(get.get(project.id, req.user.id)));
  });

  router.delete('/:id', (req, res) => {
    const project = findOwned(req);
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    res.status(204).end();
  });

  // --- Kanban stages ---
  router.get('/:id/stages', (req, res) => {
    res.json(stages.list(findOwned(req).id));
  });

  router.post('/:id/stages', (req, res) => {
    const project = findOwned(req);
    stages.add(project.id, req.body?.name);
    res.status(201).json(stages.list(project.id));
  });

  // Must come before '/:id/stages/:stageId'.
  router.put('/:id/stages/order', (req, res) => {
    const project = findOwned(req);
    stages.reorder(project.id, req.body?.ids);
    res.json(stages.list(project.id));
  });

  router.patch('/:id/stages/:stageId', (req, res) => {
    const project = findOwned(req);
    stages.rename(stages.get(project.id, req.params.stageId), req.body?.name);
    res.json(stages.list(project.id));
  });

  router.delete('/:id/stages/:stageId', (req, res) => {
    const project = findOwned(req);
    const moved = stages.remove(project.id, stages.get(project.id, req.params.stageId));
    res.json({ moved, stages: stages.list(project.id) });
  });

  return router;
}

export function assertProjectOwned(db, projectId, userId) {
  if (projectId === null) return null;
  const id = Number(projectId);
  if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM projects WHERE id = ? AND user_id = ?').get(id, userId)) {
    throw badRequest('Projet inconnu.');
  }
  return id;
}
