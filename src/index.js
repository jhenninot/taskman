import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { ensureAdmin, purgeExpiredSessions } from './auth.js';
import { openDb } from './db.js';
import { createNotifier, loadVapidKeys } from './push.js';
import { startReminderLoop } from './reminders.js';
import { startCalendarLoop } from './calendars.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const env = process.env;

const dataDir = env.DATA_DIR ?? path.join(root, 'data');
const db = openDb(path.join(dataDir, 'taskman.db'));

ensureAdmin(db, { username: env.ADMIN_USER, password: env.ADMIN_PASSWORD });
purgeExpiredSessions(db);
setInterval(() => purgeExpiredSessions(db), 6 * 3600_000).unref();

const vapid = loadVapidKeys(db);
const notifier = createNotifier(db, {
  vapid,
  subject: env.VAPID_SUBJECT ?? env.PUBLIC_URL ?? 'mailto:admin@example.com',
});
startReminderLoop(db, notifier, Number(env.REMINDER_INTERVAL_SECONDS ?? 30) * 1000);

startCalendarLoop(db, { minutes: Number(env.CALENDAR_SYNC_MINUTES ?? 15) });

const secure = env.COOKIE_SECURE ?? 'auto';
const app = createApp(db, {
  notifier,
  staticDir: env.STATIC_DIR ?? path.join(root, 'client', 'dist'),
  secureCookies: secure === 'auto' ? 'auto' : secure === 'true',
  defaultReminderHour: Number(env.DEFAULT_REMINDER_HOUR ?? 8),
  attachmentsDir: path.join(dataDir, 'attachments'),
  maxAttachmentBytes: Number(env.ATTACHMENT_MAX_MB ?? 25) * 1024 * 1024,
});

const port = Number(env.PORT ?? 3000);
const server = app.listen(port, () => console.log(`[taskman] Prêt sur http://0.0.0.0:${port}`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
