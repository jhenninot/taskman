const dayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** « Aujourd’hui », « Demain » or the day in full, for a due day « AAAA-MM-JJ ». */
export function dueLabel(day, now = new Date()) {
  if (day === dayKey(now)) return 'À faire aujourd’hui';
  if (day === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return 'À faire demain';
  if (day < dayKey(now)) return 'En retard';
  const [y, m, d] = day.split('-').map(Number);
  return `À faire le ${dayFormat.format(new Date(y, m - 1, d))}`;
}

export function reminderMessage(task, now = new Date()) {
  const when = task.due_at ? dueLabel(task.due_at, now) : 'Rappel';
  return {
    title: task.title,
    body: task.project_name ? `${when} · ${task.project_name}` : when,
    tag: `task-${task.id}`,
    url: `/?task=${task.id}`,
    taskId: task.id,
  };
}

/** Sends every reminder that is due, and marks it as sent. Returns how many tasks were handled. */
export async function runDueReminders(db, notifier, now = new Date()) {
  const due = db.prepare(`
    SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.done = 0 AND t.reminded_at IS NULL AND t.remind_at IS NOT NULL AND t.remind_at <= ?
    ORDER BY t.remind_at LIMIT 100`).all(now.toISOString());
  const mark = db.prepare('UPDATE tasks SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL');
  for (const task of due) {
    // Mark first so a slow or failing push service never sends the same reminder twice.
    mark.run(now.toISOString(), task.id);
    await notifier.notifyUser(task.user_id, reminderMessage(task, now));
  }
  return due.length;
}

export function startReminderLoop(db, notifier, intervalMs = 30_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDueReminders(db, notifier);
    } catch (err) {
      console.error('[taskman] Erreur dans la boucle des rappels :', err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
  return () => clearInterval(timer);
}
