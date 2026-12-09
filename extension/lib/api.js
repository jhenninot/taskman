// Shared by the popup, the options page and the service worker.

/** { server, token, defaultProject } from chrome.storage.local. */
export async function getConfig() {
  return chrome.storage.local.get(['server', 'token', 'defaultProject', 'lastProject']);
}

/** "taskman.example.fr/" -> "https://taskman.example.fr". Returns null when it is not an http(s) address. */
export function normalizeServer(input) {
  let v = String(input ?? '').trim();
  if (!v) return null;
  if (!/^[a-z]+:\/\//i.test(v)) v = `https://${v}`;
  let url;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

export const originPattern = (server) => `${new URL(server).origin}/*`;

/** Calls the Taskman REST API with the personal token. Throws an Error with the server message. */
export async function api({ server, token }, method, path, body) {
  let res;
  try {
    res = await fetch(`${server}/api${path}`, {
      method,
      credentials: 'omit',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Serveur injoignable (${server}).`);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new Error('Jeton refusé : générez-en un nouveau dans Taskman › Réglages.');
  if (!res.ok) throw new Error(data?.error ?? `Erreur ${res.status}`);
  if (data === null) throw new Error('Réponse inattendue : est-ce bien l\'adresse de Taskman ?');
  return data;
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text (a selection) -> notes HTML: a quote, one paragraph per block. */
export function quoteToHtml(text) {
  const blocks = String(text ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  if (!blocks.length) return '';
  return `<blockquote>${blocks.map((b) => `<p>${escapeHtml(b).replace(/\n/g, '<br>')}</p>`).join('')}</blockquote>`;
}

export const isWebUrl = (u) => /^https?:\/\//i.test(u ?? '');
