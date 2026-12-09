import { Router } from 'express';
import { badRequest, notFound, optionalColor, parseId, requiredTitle } from '../validate.js';

export function projectRoutes(db) {
  const router = Router();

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
    res.json(list.all(req.user.id));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredTitle(body.name, 'name', 200);
    const color = optionalColor(body, 'color') ?? '#2563eb';
    const info = db.prepare('INSERT INTO projects (user_id, name, color) VALUES (?, ?, ?)').run(req.user.id, name, color);
    res.status(201).json(get.get(info.lastInsertRowid, req.user.id));
  });

  router.patch('/:id', (req, res) => {
    const project = findOwned(req);
    const body = req.body ?? {};
    const name = 'name' in body ? requiredTitle(body.name, 'name', 200) : project.name;
    const color = optionalColor(body, 'color') ?? project.color;
    db.prepare('UPDATE projects SET name = ?, color = ? WHERE id = ?').run(name, color, project.id);
    res.json(get.get(project.id, req.user.id));
  });

  router.delete('/:id', (req, res) => {
    const project = findOwned(req);
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    res.status(204).end();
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
