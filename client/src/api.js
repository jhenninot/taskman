import { nativeSync } from './native.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function call(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) {
    if (method !== 'GET') nativeSync();
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/login')) onUnauthorized();
    throw new ApiError(res.status, data.error || `Erreur ${res.status}`);
  }
  // Android app: any change may move a reminder or today's list, so resync alarms and widget.
  if (method !== 'GET') nativeSync();
  return data;
}

export const api = {
  me: () => call('GET', '/auth/me'),
  login: (username, password) => call('POST', '/auth/login', { username, password }),
  logout: () => call('POST', '/auth/logout'),
  changePassword: (currentPassword, newPassword) => call('POST', '/auth/password', { currentPassword, newPassword }),

  clients: () => call('GET', '/clients'),
  createClient: (c) => call('POST', '/clients', c),
  updateClient: (id, c) => call('PATCH', `/clients/${id}`, c),
  deleteClient: (id) => call('DELETE', `/clients/${id}`),

  projects: () => call('GET', '/projects'),
  createProject: (p) => call('POST', '/projects', p),
  updateProject: (id, p) => call('PATCH', `/projects/${id}`, p),
  deleteProject: (id) => call('DELETE', `/projects/${id}`),
  addStage: (projectId, name) => call('POST', `/projects/${projectId}/stages`, { name }),
  renameStage: (projectId, id, name) => call('PATCH', `/projects/${projectId}/stages/${id}`, { name }),
  reorderStages: (projectId, ids) => call('PUT', `/projects/${projectId}/stages/order`, { ids }),
  deleteStage: (projectId, id) => call('DELETE', `/projects/${projectId}/stages/${id}`),

  tasks: () => call('GET', '/tasks'),
  createTask: (t) => call('POST', '/tasks', t),
  updateTask: (id, t) => call('PATCH', `/tasks/${id}`, t),
  deleteTask: (id) => call('DELETE', `/tasks/${id}`),

  tokens: () => call('GET', '/tokens'),
  createToken: (name) => call('POST', '/tokens', { name }),
  revokeToken: (id) => call('DELETE', `/tokens/${id}`),

  pushKey: () => call('GET', '/push/public-key'),
  pushSubscribe: (sub) => call('POST', '/push/subscribe', sub),
  pushUnsubscribe: (endpoint) => call('POST', '/push/unsubscribe', { endpoint }),
  pushTest: () => call('POST', '/push/test'),

  androidRelease: () => call('GET', '/app/android'),
  extensionRelease: () => call('GET', '/app/extension'),
};
