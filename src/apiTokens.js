import crypto from 'node:crypto';
import { requiredTitle } from './validate.js';

const PREFIX = 'tm_';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Personal API tokens: shown once at creation, then only their hash is kept. */
export function apiTokenStore(db) {
  const byHash = db.prepare(`
    SELECT t.id AS token_id, u.id, u.username FROM api_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ?`);
  const touch = db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?');

  return {
    create(userId, rawName) {
      const name = requiredTitle(rawName, 'name', 100);
      const token = PREFIX + crypto.randomBytes(32).toString('base64url');
      const info = db.prepare('INSERT INTO api_tokens (user_id, name, token_hash, hint) VALUES (?, ?, ?, ?)')
        .run(userId, name, sha256(token), token.slice(-4));
      return { id: info.lastInsertRowid, token };
    },
    list: (userId) => db.prepare(`SELECT id, name, hint, created_at, last_used_at FROM api_tokens
      WHERE user_id = ? ORDER BY created_at DESC`).all(userId),
    revoke: (userId, id) => db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(id, userId).changes > 0,

    /** Returns { id, username, token_id } for a valid token, or null. */
    verify(token) {
      if (typeof token !== 'string' || !token.startsWith(PREFIX) || token.length > 200) return null;
      const user = byHash.get(sha256(token));
      if (!user) return null;
      // Write at most once a minute per token.
      const now = new Date();
      const last = db.prepare('SELECT last_used_at FROM api_tokens WHERE id = ?').get(user.token_id).last_used_at;
      if (!last || now - new Date(last) > 60_000) touch.run(now.toISOString(), user.token_id);
      return user;
    },
  };
}

export function bearerToken(req) {
  const auth = req.headers.authorization;
  return auth && /^bearer /i.test(auth) ? auth.slice(7).trim() : null;
}
