import { Router } from 'express';
import {
  badRequest, notFound, optionalDate, optionalLink, optionalMinutes, optionalString, parseId, requiredTitle,
} from '../validate.js';
import { appendLinkToNotes, escapeHtml, sanitizeNotes } from '../richtext.js';
import { stageStore } from '../stages.js';
import { assertProjectOwned } from './projects.js';
import { IMPORTANCES, PRIORITIES } from '../db.js';

/** « priority » / « importance » from a body: undefined when absent, 400 when not a known value. */
function optionalChoice(body, key, values) {
  if (!(key in body)) return undefined;
  if (!values.includes(body[key])) throw badRequest(`« ${key} » doit valoir ${values.join(', ')}.`);
  return body[key];
}
/** A query filter « a,b »: the known values listed, or null when absent. */
function choiceFilter(value, values) {
  if (typeof value !== 'string' || !value) return null;
  const list = value.split(',').filter((v) => values.includes(v));
  if (!list.length) throw badRequest(`Valeur inconnue : ${value}.`);
  return list;
}
const PRIORITY_RANK = "CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END";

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
  const stages = stageStore(db);
  const COLS = '*, (SELECT COUNT(*) FROM task_attachments ta WHERE ta.task_id = tasks.id) AS attachment_count';
  const get = db.prepare(`SELECT ${COLS} FROM tasks WHERE id = ? AND user_id = ?`);

  const serialize = (t) => t && { ...t, done: Boolean(t.done) };

  // Pictures placed in the notes are attachments: keep them linked to the task (the user's own only).
  const linkImage = db.prepare(`INSERT OR IGNORE INTO task_attachments (task_id, attachment_id)
    SELECT ?, id FROM attachments WHERE id = ? AND user_id = ?`);
  const linkNoteImages = (taskId, userId, notes) => {
    for (const m of (notes ?? '').matchAll(/src="\/api\/attachments\/(\d+)\/file"/g)) linkImage.run(taskId, Number(m[1]), userId);
  };

  const findStage = (projectId, stageId) => {
    const id = Number(stageId);
    const stage = Number.isInteger(id) && db.prepare('SELECT * FROM stages WHERE id = ? AND project_id = ?').get(id, projectId);
    if (!stage) throw badRequest('Étape inconnue pour ce projet.');
    return stage;
  };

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
    for (const [key, values] of [['priority', PRIORITIES], ['importance', IMPORTANCES]]) {
      const list = choiceFilter(req.query[key], values);
      if (list) {
        where.push(`${key} IN (${list.map((_, i) => `@${key}${i}`).join(', ')})`);
        list.forEach((v, i) => { params[`${key}${i}`] = v; });
      }
    }
    // Free-text search (browser extension): every word must appear in the title, notes or link.
    const words = typeof req.query.q === 'string' ? req.query.q.trim().split(/\s+/).filter(Boolean).slice(0, 8) : [];
    words.forEach((w, i) => {
      where.push(`(title LIKE @w${i} ESCAPE '\\' OR notes LIKE @w${i} ESCAPE '\\' OR link LIKE @w${i} ESCAPE '\\')`);
      params[`w${i}`] = `%${w.replace(/[\\%_]/g, '\\$&')}%`;
    });
    const limit = Number(req.query.limit);
    const rows = db.prepare(`
      SELECT ${COLS} FROM tasks WHERE ${where.join(' AND ')}
      ORDER BY ${words.length ? 'done, updated_at DESC'
    : req.query.sort === 'priority' ? `done, ${PRIORITY_RANK}, due_at IS NULL, due_at, created_at`
      : 'done, due_at IS NULL, due_at, created_at'}
      ${Number.isInteger(limit) && limit > 0 ? `LIMIT ${Math.min(limit, 200)}` : ''}`).all(params);
    res.json(rows.map(serialize));
  });

  router.get('/:id', (req, res) => {
    res.json(serialize(findOwned(req)));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const title = requiredTitle(body.title);
    const notes = sanitizeNotes(optionalString(body, 'notes', { max: 100_000 }) ?? '');
    const link = optionalLink(body, 'link') ?? '';
    const projectId = assertProjectOwned(db, body.project_id ?? null, req.user.id);
    const dueAt = optionalDate(body, 'due_at') ?? null;
    let reminder = optionalMinutes(body, 'reminder_minutes');
    if (reminder === undefined) reminder = dueAt ? defaultReminderMinutes : null;
    const { remind_at, reminded_at } = scheduleReminder(dueAt, reminder);
    let stage = null;
    if (projectId !== null) {
      stage = body.stage_id != null ? findStage(projectId, body.stage_id) : stages.todo(projectId);
    } else if (body.stage_id != null) throw badRequest('Une tâche sans projet n\'a pas d\'étape.');
    const done = stage?.kind === 'done' ? 1 : 0;
    const priority = optionalChoice(body, 'priority', PRIORITIES) ?? 'medium';
    const importance = optionalChoice(body, 'importance', IMPORTANCES) ?? 'none';
    const info = db.prepare(`
      INSERT INTO tasks (user_id, project_id, title, notes, link, due_at, reminder_minutes, remind_at, reminded_at,
        stage_id, position, done, done_at, priority, importance)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(req.user.id, projectId, title, notes, link, dueAt, reminder, remind_at,
      reminded_at, stage?.id ?? null, stage ? stages.nextTaskPosition(stage.id) : 0, done, done ? new Date().toISOString() : null,
      priority, importance);
    linkNoteImages(info.lastInsertRowid, req.user.id, notes);
    res.status(201).json(serialize(get.get(info.lastInsertRowid, req.user.id)));
  });

  router.patch('/:id', (req, res) => {
    const task = findOwned(req);
    const body = req.body ?? {};
    const next = { ...task };
    if ('title' in body) next.title = requiredTitle(body.title);
    const notes = optionalString(body, 'notes', { max: 100_000 });
    if (notes !== undefined) next.notes = sanitizeNotes(notes);
    const link = optionalLink(body, 'link');
    if (link !== undefined) next.link = link;
    next.priority = optionalChoice(body, 'priority', PRIORITIES) ?? task.priority;
    next.importance = optionalChoice(body, 'importance', IMPORTANCES) ?? task.importance;
    if ('project_id' in body) next.project_id = assertProjectOwned(db, body.project_id, req.user.id);
    const dueAt = optionalDate(body, 'due_at');
    if (dueAt !== undefined) next.due_at = dueAt;
    const reminder = optionalMinutes(body, 'reminder_minutes');
    if (reminder !== undefined) next.reminder_minutes = reminder;
    if ('done' in body) {
      if (typeof body.done !== 'boolean') throw badRequest('« done » doit être un booléen.');
      next.done = body.done ? 1 : 0;
    }
    if ('position' in body) {
      if (typeof body.position !== 'number' || !Number.isFinite(body.position)) throw badRequest('« position » doit être un nombre.');
      next.position = body.position;
    }

    // Kanban stage: an explicit stage wins; otherwise follow the project and the done flag.
    let stage;
    if ('stage_id' in body) {
      if (next.project_id === null) throw badRequest('Une tâche sans projet n\'a pas d\'étape.');
      stage = findStage(next.project_id, body.stage_id);
    } else if (next.project_id !== task.project_id) {
      stage = next.project_id === null ? null : (next.done ? stages.done : stages.todo)(next.project_id);
    } else if ('done' in body && next.project_id !== null) {
      const current = task.stage_id && db.prepare('SELECT kind FROM stages WHERE id = ?').get(task.stage_id);
      if (next.done && current?.kind !== 'done') stage = stages.done(next.project_id);
      else if (!next.done && (!current || current.kind === 'done')) stage = stages.todo(next.project_id);
    }
    if (stage !== undefined) {
      next.stage_id = stage?.id ?? null;
      if (stage) next.done = stage.kind === 'done' ? 1 : 0;
      if (next.stage_id !== task.stage_id && !('position' in body)) {
        next.position = stage ? stages.nextTaskPosition(stage.id) : 0;
      }
    }
    if (next.done !== task.done) next.done_at = next.done ? new Date().toISOString() : null;
    if (next.due_at !== task.due_at || next.reminder_minutes !== task.reminder_minutes) {
      Object.assign(next, scheduleReminder(next.due_at, next.reminder_minutes));
    }
    db.prepare(`
      UPDATE tasks SET title = @title, notes = @notes, link = @link, project_id = @project_id, due_at = @due_at,
        reminder_minutes = @reminder_minutes, remind_at = @remind_at, reminded_at = @reminded_at,
        done = @done, done_at = @done_at, stage_id = @stage_id, position = @position,
        priority = @priority, importance = @importance, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = @id`).run(next);
    if (notes !== undefined) linkNoteImages(task.id, req.user.id, next.notes);
    res.json(serialize(get.get(task.id, req.user.id)));
  });

  /**
   * Attaches a web page to a task (browser extension, Android share): fills the Link field when it is
   * empty, otherwise appends the page to a « Liens » list at the end of the notes.
   * Answers { task, placed: 'link' | 'notes' | 'already' }.
   */
  router.post('/:id/links', (req, res) => {
    const task = findOwned(req);
    const body = req.body ?? {};
    const url = optionalLink(body, 'url');
    if (!url) throw badRequest('« url » est obligatoire.');
    const title = (optionalString(body, 'title', { max: 500 }) ?? '').trim() || url;
    let placed;
    if (!task.link) {
      db.prepare(`UPDATE tasks SET link = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`).run(url, task.id);
      placed = 'link';
    } else if (task.link === url || task.notes.includes(`href="${escapeHtml(url)}"`)) {
      placed = 'already';
    } else {
      db.prepare(`UPDATE tasks SET notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`)
        .run(appendLinkToNotes(task.notes, url, title), task.id);
      placed = 'notes';
    }
    res.json({ task: serialize(get.get(task.id, req.user.id)), placed });
  });

  router.delete('/:id', (req, res) => {
    const task = findOwned(req);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
    res.status(204).end();
  });

  return router;
}
