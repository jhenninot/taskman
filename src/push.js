import * as webpush from 'web-push';
import { getSetting, setSetting } from './db.js';

/** Returns VAPID keys from the environment, or generates them once and keeps them in the database. */
export function loadVapidKeys(db, env = process.env) {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  }
  const stored = getSetting(db, 'vapid');
  if (stored) return JSON.parse(stored);
  const keys = webpush.generateVAPIDKeys();
  setSetting(db, 'vapid', JSON.stringify(keys));
  return keys;
}

/**
 * Builds the object that sends a notification to every device of a user.
 * `send` is web-push's sendNotification by default; tests pass a fake.
 */
export function createNotifier(db, { vapid, subject, send } = {}) {
  const sendFn = send ?? ((sub, payload) =>
    webpush.sendNotification(sub, payload, {
      vapidDetails: { subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
      TTL: 60 * 60,
      urgency: 'high',
    }));
  const subsOf = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?');
  const remove = db.prepare('DELETE FROM push_subscriptions WHERE id = ?');

  return {
    publicKey: vapid?.publicKey,
    async notifyUser(userId, message) {
      const payload = JSON.stringify(message);
      let delivered = 0;
      for (const s of subsOf.all(userId)) {
        try {
          await sendFn({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
          delivered++;
        } catch (err) {
          // 404/410: the browser dropped the subscription, so forget it.
          if (err?.statusCode === 404 || err?.statusCode === 410) remove.run(s.id);
          else console.error('[taskman] Échec d’envoi de notification :', err?.statusCode ?? '', err?.body ?? err?.message);
        }
      }
      return delivered;
    },
  };
}

export function saveSubscription(db, userId, sub) {
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || typeof p256dh !== 'string' || typeof auth !== 'string') {
    return false;
  }
  db.prepare(`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
    .run(userId, endpoint, p256dh, auth);
  return true;
}
