const timeFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function reminderMessage(task, now = new Date()) {
  const due = new Date(task.due_at);
  const minutes = Math.round((due - now) / 60_000);
  let when;
  if (minutes <= 0) when = 'Échéance maintenant';
  else if (minutes < 60) when = `Échéance dans ${minutes} min`;
  else when = `Échéance : ${timeFormat.format(due)}`;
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
