import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { apiTokenStore, bearerToken } from './apiTokens.js';

export const SESSION_COOKIE = 'taskman_session';
const SESSION_DAYS = 30;
const MIN_PASSWORD_LENGTH = 8;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  }
  return null;
}

export function createUser(db, username, password) {
  const hash = bcrypt.hashSync(password, 12);
  const info = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, hash);
  return info.lastInsertRowid;
}

export function setPassword(db, userId, password) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), userId);
}

/** Creates the admin account from env vars the first time, when there is no user yet. */
export function ensureAdmin(db, { username, password }, log = console) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;
  if (!username || !password) {
    log.warn('[taskman] Aucun utilisateur : définissez ADMIN_USER et ADMIN_PASSWORD pour créer le premier compte.');
    return;
  }
  const err = validatePassword(password);
  if (err) throw new Error(`ADMIN_PASSWORD invalide : ${err}`);
  createUser(db, username, password);
  log.info(`[taskman] Compte administrateur « ${username} » créé.`);
}

let cachedDummy;
const dummyHash = () => (cachedDummy ??= bcrypt.hashSync('taskman-dummy-password', 12));

export function verifyCredentials(db, username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username ?? ''));
  // Compare against a dummy hash when the user does not exist, so timing does not reveal it.
  const hash = user?.password_hash ?? dummyHash();
  const ok = bcrypt.compareSync(String(password ?? ''), hash);
  return ok && user ? user : null;
}

export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires.toISOString());
  return { token, expires };
}

export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function purgeExpiredSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function sessionToken(req) {
  return readCookie(req, SESSION_COOKIE);
}

/**
 * Attaches req.user when the session cookie is valid, or when an API token is sent
 * as `Authorization: Bearer tm_…` (then req.authToken holds the token id).
 */
export function loadUser(db) {
  const stmt = db.prepare(`
    SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`);
  const tokens = apiTokenStore(db);
  return (req, _res, next) => {
    const token = sessionToken(req);
    req.user = token ? stmt.get(sha256(token), new Date().toISOString()) ?? null : null;
    req.authToken = null;
    const bearer = !req.user && bearerToken(req);
    if (bearer) {
      const found = tokens.verify(bearer);
      if (found) {
        req.user = { id: found.id, username: found.username };
        req.authToken = found.token_id;
      }
    }
    next();
  };
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentification requise.' });
  next();
}

/** Very small in-memory limiter for login attempts, keyed by IP. */
export function loginLimiter({ max = 10, windowMs = 15 * 60_000 } = {}) {
  const hits = new Map();
  return {
    check(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) return true;
      return entry.count < max;
    },
    fail(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + windowMs });
      else entry.count++;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}
