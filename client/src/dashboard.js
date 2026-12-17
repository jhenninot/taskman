import { dayDiff } from './dates.js';
import { PRIORITY_RANK } from './priority.js';

/** Time bucket of an open task: late | today | week (next 7 days) | later | none (no due date). */
export function bucket(task, now = new Date()) {
  if (!task.due_at) return 'none';
  const diff = dayDiff(task.due_at, now);
  if (diff < 0) return 'late';
  if (diff === 0) return 'today';
  if (diff <= 7) return 'week';
  return 'later';
}

/** By due day, then reminder hour (none last), then creation. */
export const byDue = (a, b) => (a.due_at ?? '￿').localeCompare(b.due_at ?? '￿')
  || (a.reminder_hour ?? 99) - (b.reminder_hour ?? 99) || a.id - b.id;
/** Dashboard lists: highest priority first (Traitement immédiat on top), then by due date. */
export const byPriorityThenDue = (a, b) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) || byDue(a, b);

/** Everything the dashboard shows, computed from the projects and tasks the app already loads. */
export function summarize(projects, tasks, now = new Date()) {
  const open = tasks.filter((t) => !t.done);
  const buckets = { late: [], today: [], week: [], later: [], none: [] };
  for (const t of [...open].sort(byPriorityThenDue)) buckets[bucket(t, now)].push(t);

  const projectCards = projects.map((p) => {
    const mine = open.filter((t) => t.project_id === p.id).sort(byDue);
    const stages = (p.stages ?? []).map((s) => ({ id: s.id, name: s.name, kind: s.kind, count: s.task_count ?? 0 }));
    const total = stages.reduce((sum, s) => sum + s.count, 0);
    const done = stages.filter((s) => s.kind === 'done').reduce((sum, s) => sum + s.count, 0);
    const inProgress = stages.filter((s) => s.kind === 'middle').reduce((sum, s) => sum + s.count, 0);
    return {
      project: p,
      stages,
      total,
      open: mine.length,
      inProgress,
      percent: total ? Math.round((done / total) * 100) : 0,
      late: mine.filter((t) => bucket(t, now) === 'late').length,
      next: mine.find((t) => t.due_at) ?? null,
    };
  });

  const inbox = open.filter((t) => !t.project_id).sort(byPriorityThenDue);
  return {
    buckets,
    projectCards,
    inbox,
    counts: {
      late: buckets.late.length,
      today: buckets.today.length,
      week: buckets.week.length,
      inbox: inbox.length,
    },
  };
}

/** Shades of the project colour for the intermediate stages, green for done. */
export function stageColor(color, stage, index, stages) {
  if (stage.kind === 'done') return '#22c55e';
  const steps = Math.max(stages.length - 2, 1);
  return `color-mix(in srgb, ${color} ${100 - Math.round((Math.min(index, steps) / steps) * 60)}%, white)`;
}

/** Stage of a task within its project (for the cards): stage, position, stage count and colour. Null without project/stage. */
export function stageOf(task, project) {
  const stages = project?.stages ?? [];
  const index = stages.findIndex((s) => s.id === task.stage_id);
  if (index < 0) return null;
  const stage = stages[index];
  return { id: stage.id, name: stage.name, kind: stage.kind, index, total: stages.length, color: stageColor(project.color, stage, index, stages) };
}
