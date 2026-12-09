import { Router } from 'express';
import { saveSubscription } from '../push.js';
import { badRequest } from '../validate.js';

export function pushRoutes(db, notifier) {
  const router = Router();

  router.get('/public-key', (_req, res) => {
    res.json({ publicKey: notifier.publicKey });
  });

  router.post('/subscribe', (req, res) => {
    if (!saveSubscription(db, req.user.id, req.body)) throw badRequest('Abonnement push invalide.');
    res.status(201).json({ ok: true });
  });

  router.post('/unsubscribe', (req, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== 'string') throw badRequest('« endpoint » est obligatoire.');
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, req.user.id);
    res.status(204).end();
  });

  router.post('/test', async (req, res) => {
    const delivered = await notifier.notifyUser(req.user.id, {
      title: 'Taskman',
      body: 'Les notifications fonctionnent sur cet appareil.',
      tag: 'taskman-test',
      url: '/',
    });
    res.json({ delivered });
  });

  return router;
}
