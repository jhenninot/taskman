import { Router } from 'express';
import {
  badRequest, notFound, optionalDate, optionalMinutes, optionalString, parseId, requiredTitle,
} from '../validate.js';
import { assertProjectOwned } from './projects.js';

/**
 * Computes when the reminder fires. Returns { remind_at, reminded_at }.
 * - no due date or reminder disabled: nothing to send;
 * - reminder time already passed but task still upcoming: send as soon as possible;
 * - task already overdue: considered sent, so editing an old task does not notify.
 */
export function scheduleReminder(dueAt, reminderMinutes, now = new Date()) {
  if (!dueAt || reminderMinutes === null || reminderMinutes === undefined) {
    return { remind_at: null, reminded_at: null };
  }
  const due = new Date(dueAt);
  const remind = new Date(due.getTime() - reminderMinutes * 60_000);
  if (due <= now) return { remind_at: remind.toISOString(), reminded_at: now.toISOString() };
  return { remind_at: (remind < now ? now : remind).toISOString(), reminded_at: null };
}

export function taskRoutes(db, { defaultReminderMinutes }) {
  const router = Router();
  const get = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?');

  const serialize = (t) => t && { ...t, done: Boolean(t.done) };

  const findOwned = (req) => {
    const task = get.get(parseId(req.params.id), req.user.id);
    if (!task) throw notFound('Tâche introuvable.');
    return task;
  };

  router.get('/', (req, res) => {
    const where = ['user_id = @user'];
    const params = { user: req.user.id };
    if (req.query.project_id !== undefined) {
      if (req.query.project_id === 'none') where.push('project_id IS NULL');
      else {
        where.push('project_id = @project');
        params.project = Number(req.query.project_id);
      }
    }
    if (req.query.done === '0' || req.query.done === '1') {
      where.push('done = @done');
      params.done = Number(req.query.done);
    }
    const rows = db.prepare(`
      SELECT * FROM tasks WHERE ${where.join(' AND ')}
      ORDER BY done, due_at IS NULL, due_at, created_at`).all(params);
    res.json(rows.map(serialize));
  });

  router.get('/:id', (req, res) => {
    res.json(serialize(findOwned(req)));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const title = requiredTitle(body.title);
    const notes = optionalString(body, 'notes') ?? '';
    const projectId = assertProjectOwned(db, body.project_id ?? null, req.user.id);
    const dueAt = optionalDate(body, 'due_at') ?? null;
    let reminder = optionalMinutes(body, 'reminder_minutes');
    if (reminder === undefined) reminder = dueAt ? defaultReminderMinutes : null;
    const { remind_at, reminded_at } = scheduleReminder(dueAt, reminder);
    const info = db.prepare(`
      INSERT INTO tasks (user_id, project_id, title, notes, due_at, reminder_minutes, remind_at, reminded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(req.user.id, projectId, title, notes, dueAt, reminder, remind_at, reminded_at);
    res.status(201).json(serialize(get.get(info.lastInsertRowid, req.user.id)));
  });

  router.patch('/:id', (req, res) => {
    const task = findOwned(req);
    const body = req.body ?? {};
    const next = { ...task };
    if ('title' in body) next.title = requiredTitle(body.title);
    const notes = optionalString(body, 'notes');
    if (notes !== undefined) next.notes = notes;
    if ('project_id' in body) next.project_id = assertProjectOwned(db, body.project_id, req.user.id);
    const dueAt = optionalDate(body, 'due_at');
    if (dueAt !== undefined) next.due_at = dueAt;
    const reminder = optionalMinutes(body, 'reminder_minutes');
    if (reminder !== undefined) next.reminder_minutes = reminder;
    if ('done' in body) {
      if (typeof body.done !== 'boolean') throw badRequest('« done » doit être un booléen.');
      next.done = body.done ? 1 : 0;
      next.done_at = body.done ? (task.done ? task.done_at : new Date().toISOString()) : null;
    }
    if (next.due_at !== task.due_at || next.reminder_minutes !== task.reminder_minutes) {
      Object.assign(next, scheduleReminder(next.due_at, next.reminder_minutes));
    }
    db.prepare(`
      UPDATE tasks SET title = @title, notes = @notes, project_id = @project_id, due_at = @due_at,
        reminder_minutes = @reminder_minutes, remind_at = @remind_at, reminded_at = @reminded_at,
        done = @done, done_at = @done_at, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = @id`).run(next);
    res.json(serialize(get.get(task.id, req.user.id)));
  });

  router.delete('/:id', (req, res) => {
    const task = findOwned(req);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
    res.status(204).end();
  });

  return router;
}
