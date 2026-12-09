import { api } from './api.js';

const urlBase64ToUint8Array = (base64) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export function pushSupport() {
  if (!window.isSecureContext) return { ok: false, reason: 'Les notifications nécessitent HTTPS.' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return {
      ok: false,
      reason: ios
        ? 'Sur iPhone/iPad : touchez Partager puis « Sur l’écran d’accueil », et ouvrez Taskman depuis l’icône.'
        : 'Ce navigateur ne gère pas les notifications push.',
    };
  }
  return { ok: true };
}

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function currentSubscription() {
  if (!pushSupport().ok) return null;
  return (await registration()).pushManager.getSubscription();
}

export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications refusées dans le navigateur.');
  const reg = await registration();
  const { publicKey } = await api.pushKey();
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Re-subscribe if the server key changed.
    const key = sub.options?.applicationServerKey;
    const current = key ? btoa(String.fromCharCode(...new Uint8Array(key))) : null;
    const wanted = btoa(String.fromCharCode(...urlBase64ToUint8Array(publicKey)));
    if (current && current !== wanted) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api.pushSubscribe(sub.toJSON());
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api.pushUnsubscribe(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}

/** Keeps the server in sync if the browser already has a subscription (e.g. after a re-login). */
export async function syncPush() {
  const sub = await currentSubscription().catch(() => null);
  if (sub && Notification.permission === 'granted') await api.pushSubscribe(sub.toJSON()).catch(() => {});
}
