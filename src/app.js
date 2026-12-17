import express from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { loadUser, requireUser } from './auth.js';
import os from 'node:os';
import { attachmentStore } from './attachments.js';
import { attachmentRoutes, publicFileRoutes } from './routes/attachments.js';
import { appRoutes } from './routes/app.js';
import { authRoutes } from './routes/auth.js';
import { calendarRoutes } from './routes/calendars.js';
import { clientRoutes } from './routes/clients.js';
import { emailImportRoutes } from './routes/emailImport.js';
import { emailViewRoutes } from './routes/emailView.js';
import { mcpRoutes } from './mcp/http.js';
import { projectRoutes } from './routes/projects.js';
import { pushRoutes } from './routes/push.js';
import { taskRoutes } from './routes/tasks.js';
import { tokenRoutes } from './routes/tokens.js';
import { publicTaskFeedRoutes, taskFeedRoutes } from './taskFeed.js';

export function createApp(db, {
  notifier,
  staticDir,
  secureCookies = 'auto',
  trustProxy = 1,
  defaultReminderHour = 8,
  fetchImpl,
  calendarFetch,
  attachmentsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskman-files-')),
  maxAttachmentBytes = 25 * 1024 * 1024,
} = {}) {
  const files = attachmentStore(db, { dir: attachmentsDir, maxBytes: maxAttachmentBytes });
  const app = express();
  app.locals.attachments = files; // attachmentStore: saveBuffer() for features that create files server-side
  app.set('trust proxy', trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '1mb' }));
  app.use(loadUser(db));

  // Reject cross-site form posts: every mutating API call must be JSON (file uploads carry X-Filename instead).
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' && ['/attachments', '/email-import'].includes(req.path) && req.headers['x-filename']) return next();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['content-length'] !== '0'
      && req.headers['content-type'] && !req.is('application/json')) {
      return res.status(415).json({ error: 'Content-Type application/json attendu.' });
    }
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/files', publicFileRoutes(db, files));
  app.use('/api/attachments', requireUser, emailViewRoutes(db, files));
  app.use('/api/attachments', requireUser, attachmentRoutes(db, files));
  app.use('/api/email-import', requireUser, emailImportRoutes(db, files));
  app.use('/api/auth', authRoutes(db, { secureCookies }));
  app.use('/api/app', requireUser, appRoutes({ fetchImpl }));
  app.use('/api/calendars', requireUser, calendarRoutes(db, { fetchImpl: calendarFetch }));
  app.use('/api/clients', requireUser, clientRoutes(db));
  app.use('/api/projects', requireUser, projectRoutes(db));
  app.use('/api/tasks', requireUser, taskRoutes(db, { defaultReminderHour }));
  app.use('/api/push', requireUser, pushRoutes(db, notifier));
  app.use('/api/tokens', requireUser, tokenRoutes(db));
  app.use('/api/task-feed', requireUser, taskFeedRoutes(db));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue.' }));
  app.use('/mcp', mcpRoutes(db));
  app.use('/ical', publicTaskFeedRoutes(db));

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, {
      index: false,
      setHeaders(res, file) {
        // The service worker and the manifest must never be cached, so updates reach devices.
        if (/(sw\.js|manifest\.webmanifest|index\.html)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
        else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    const index = path.join(staticDir, 'index.html');
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON invalide.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Fichier trop volumineux.' });
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Erreur interne.' : err.message });
  });

  return app;
}
