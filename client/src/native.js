/**
 * Bridge to the Android app (Capacitor, plugin "TaskmanNative").
 * In a browser or the PWA every helper is a no-op, so the web app works unchanged.
 */
const cap = () => window.Capacitor;

export const isNative = () => Boolean(cap()?.isNativePlatform?.() && /TaskmanAndroid/.test(navigator.userAgent));

export function nativeCall(method, options = {}) {
  if (!isNative()) return Promise.reject(new Error('Disponible uniquement dans l’application Android.'));
  return cap().nativePromise('TaskmanNative', method, options);
}

/** Listens to a plugin event; returns a function that stops listening. */
export function onNativeEvent(eventName, callback) {
  if (!isNative()) return () => {};
  const handle = cap().addListener('TaskmanNative', eventName, callback);
  return () => handle.remove();
}

let syncTimer = null;
/** Asks the app to reschedule reminders and refresh the widget (debounced). */
export function nativeSync() {
  if (!isNative()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => nativeCall('sync').catch(() => {}), 800);
}

/** First http(s) URL found in a shared text, or ''. */
export function extractUrl(text) {
  return String(text ?? '').match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? '';
}

/** Turns an Android "Partager" payload into a new task draft: { title, link }. */
export function sharedTaskDraft(text, subject) {
  const link = extractUrl(text);
  const rest = String(text ?? '').replace(link, '').replace(/\s+/g, ' ').trim();
  const title = String(subject ?? '').trim() || rest || '';
  return { title: title.slice(0, 500), link };
}

/** Android phone or tablet browsing the web app (not the Android app itself). */
export const isAndroidBrowser = () => /Android/i.test(navigator.userAgent) && !isNative();

export const ANDROID_APK_URL = '/api/app/android.apk';
