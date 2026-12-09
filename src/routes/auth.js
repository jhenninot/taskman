import { Router } from 'express';
import {
  SESSION_COOKIE, createSession, destroySession, loginLimiter, requireUser,
  sessionToken, setPassword, validatePassword, verifyCredentials,
} from '../auth.js';
import { badRequest } from '../validate.js';

export function authRoutes(db, { secureCookies }) {
  const router = Router();
  const limiter = loginLimiter();

  const cookieOptions = (req, expires) => ({
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies === 'auto' ? req.secure : Boolean(secureCookies),
    path: '/',
    ...(expires ? { expires } : {}),
  });

  router.post('/login', (req, res) => {
    const key = req.ip;
    if (!limiter.check(key)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    }
    const { username, password } = req.body ?? {};
    const user = verifyCredentials(db, username, password);
    if (!user) {
      limiter.fail(key);
      return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
    }
    limiter.reset(key);
    const { token, expires } = createSession(db, user.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(req, expires));
    res.json({ user: { id: user.id, username: user.username } });
  });

  router.post('/logout', (req, res) => {
    destroySession(db, sessionToken(req));
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.status(204).end();
  });

  router.get('/me', requireUser, (req, res) => {
    res.json({ user: req.user });
  });

  router.post('/password', requireUser, (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (!verifyCredentials(db, req.user.username, currentPassword)) {
      throw badRequest('Mot de passe actuel incorrect.');
    }
    const err = validatePassword(newPassword);
    if (err) throw badRequest(err);
    setPassword(db, req.user.id, newPassword);
    // Log out every other device.
    const current = sessionToken(req);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    destroySession(db, current);
    const { token, expires } = createSession(db, req.user.id);
    res.cookie(SESSION_COOKIE, token, cookieOptions(req, expires));
    res.status(204).end();
  });

  return router;
}
