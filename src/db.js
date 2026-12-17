import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { plainTextToHtml } from './richtext.js';

export const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#2563eb',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX projects_user ON projects(user_id);

  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    due_at TEXT,
    reminder_minutes INTEGER,
    remind_at TEXT,
    reminded_at TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX tasks_user ON tasks(user_id);
  CREATE INDEX tasks_project ON tasks(project_id);
  CREATE INDEX tasks_remind ON tasks(remind_at) WHERE reminded_at IS NULL AND done = 0;

  CREATE TABLE push_subscriptions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2: Kanban stages per project. The first (todo) and last (done) stages are fixed;
  // "middle" stages are configurable. A task's `done` flag mirrors whether it sits in the done stage.
  `
  CREATE TABLE stages (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('todo', 'middle', 'done')),
    position INTEGER NOT NULL
  );
  CREATE INDEX stages_project ON stages(project_id, position);

  ALTER TABLE tasks ADD COLUMN stage_id INTEGER REFERENCES stages(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN position REAL NOT NULL DEFAULT 0;
  CREATE INDEX tasks_stage ON tasks(stage_id, position);

  INSERT INTO stages (project_id, name, kind, position)
    SELECT id, 'Todo', 'todo', 0 FROM projects
    UNION ALL SELECT id, 'En cours', 'middle', 1 FROM projects
    UNION ALL SELECT id, 'Terminé', 'done', 2 FROM projects;

  UPDATE tasks SET
    stage_id = (SELECT s.id FROM stages s WHERE s.project_id = tasks.project_id
                AND s.kind = CASE WHEN tasks.done THEN 'done' ELSE 'todo' END),
    position = id
  WHERE project_id IS NOT NULL;
  `,
  // v3: clients. A project belongs to at most one client; deleting a client keeps its projects.
  `
  CREATE TABLE clients (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#475569',
    contact TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX clients_user ON clients(user_id);

  ALTER TABLE projects ADD COLUMN client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL;
  CREATE INDEX projects_client ON projects(client_id);
  `,
  // v4: rich-text notes (sanitized HTML) and a link per task. Existing plain-text notes become paragraphs.
  (db) => {
    db.exec("ALTER TABLE tasks ADD COLUMN link TEXT NOT NULL DEFAULT ''");
    const update = db.prepare('UPDATE tasks SET notes = ? WHERE id = ?');
    for (const t of db.prepare("SELECT id, notes FROM tasks WHERE notes != ''").all()) {
      update.run(plainTextToHtml(t.notes), t.id);
    }
  },
  // v5: personal API tokens, used by the MCP connector (only a SHA-256 hash is stored).
  `
  CREATE TABLE api_tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT
  );
  CREATE INDEX api_tokens_user ON api_tokens(user_id);
  `,
  // v6: attachments. Files live in DATA_DIR/attachments (named by storage_key); one file can be
  // linked to several tasks. Unlinking or deleting a task keeps the file in the library.
  `
  CREATE TABLE attachments (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'doc', 'other')),
    size INTEGER NOT NULL,
    storage_key TEXT NOT NULL UNIQUE,
    width INTEGER,
    height INTEGER,
    has_thumb INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX attachments_user ON attachments(user_id, created_at);

  CREATE TABLE task_attachments (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    attachment_id INTEGER NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (task_id, attachment_id)
  );
  CREATE INDEX task_attachments_file ON task_attachments(attachment_id);
  `,
  // v7: attachment ids are never reused (a deleted id taken again showed the old picture from the
  // browser cache, in notes and thumbnails). New ids continue after the highest ever given; the gap
  // of 1000 skips ids that browsers may still hold from files deleted before this version.
  (db) => {
    const max = db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM attachments').get().n;
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('attachment_last_id', ?)").run(String(max ? max + 1000 : 0));
  },
  // v8: priority (low | medium | high | urgent = « Traitement immédiat ») and importance
  // (none | minor | major | blocking). Existing tasks become medium / none.
  `
  ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent'));
  ALTER TABLE tasks ADD COLUMN importance TEXT NOT NULL DEFAULT 'none' CHECK (importance IN ('none', 'minor', 'major', 'blocking'));
  `,
  // v9: SHA-256 of each attachment, to find duplicates. Existing files are hashed at startup.
  `
  ALTER TABLE attachments ADD COLUMN sha256 TEXT;
  CREATE INDEX attachments_hash ON attachments(user_id, sha256);
  `,
  // v10: a due date is a day (« AAAA-MM-JJ », server time zone) and the reminder an hour of that day
  // (reminder_hour, 0-23, null = none) instead of minutes before a date-time. Existing reminders move to
  // the 8 h to 22 h slot (even hours) nearest the time they used to fire; one already sent stays sent.
  (db) => {
    db.exec('ALTER TABLE tasks ADD COLUMN reminder_hour INTEGER');
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const update = db.prepare('UPDATE tasks SET due_at = ?, reminder_hour = ?, remind_at = ?, reminded_at = ? WHERE id = ?');
    for (const t of db.prepare('SELECT id, due_at, reminder_minutes, reminded_at FROM tasks WHERE due_at IS NOT NULL').all()) {
      const due = new Date(t.due_at);
      if (Number.isNaN(due.getTime())) {
        update.run(null, null, null, null, t.id);
        continue;
      }
      const day = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`;
      if (t.reminder_minutes === null) {
        update.run(day, null, null, null, t.id);
        continue;
      }
      const old = new Date(due.getTime() - t.reminder_minutes * 60_000);
      const hour = Math.min(22, Math.max(8, Math.round(old.getHours() / 2) * 2));
      const remind = new Date(due.getFullYear(), due.getMonth(), due.getDate(), hour);
      const sent = t.reminded_at ?? (remind <= now ? now.toISOString() : null);
      update.run(day, hour, remind.toISOString(), sent, t.id);
    }
    db.exec('ALTER TABLE tasks DROP COLUMN reminder_minutes');
  },
  // v11: external calendars (secret iCal addresses, e.g. Google Agenda), read-only. The server
  // re-reads each address periodically and keeps the expanded occurrences in calendar_events.
  `
  CREATE TABLE calendars (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0ea5e9',
    url TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_sync_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX calendars_user ON calendars(user_id);

  CREATE TABLE calendar_events (
    id INTEGER PRIMARY KEY,
    calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    all_day INTEGER NOT NULL DEFAULT 0,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL
  );
  CREATE INDEX calendar_events_cal ON calendar_events(calendar_id, start_at);
  `,
  // v12: a secret address per user publishing the tasks as an iCal calendar (Outlook « Calendrier
  // Internet »). The token is kept in clear so the address can be shown again in Réglages.
  `
  CREATE TABLE task_feeds (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT
  );
  `,
];

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const IMPORTANCES = ['none', 'minor', 'major', 'blocking'];

export const DEFAULT_STAGES = [
  { name: 'Todo', kind: 'todo' },
  { name: 'En cours', kind: 'middle' },
  { name: 'Terminé', kind: 'done' },
];

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      const step = MIGRATIONS[v];
      if (typeof step === 'function') step(db);
      else db.exec(step);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

export function getSetting(db, key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
