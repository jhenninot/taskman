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

  attachments: (filters = {}) => call('GET', `/attachments?${new URLSearchParams(filters)}`),
  bulkAttachments: (action, ids, taskId) => call('POST', '/attachments/bulk', { action, ids, ...(taskId ? { task_id: taskId } : {}) }),
  attachmentsZipUrl: (ids) => `/api/attachments/zip?ids=${ids.join(',')}`,
  attachmentStats: () => call('GET', '/attachments/stats'),
  renameAttachment: (id, name) => call('PATCH', `/attachments/${id}`, { name }),
  deleteAttachment: (id) => call('DELETE', `/attachments/${id}`),
  attachmentLink: (id) => call('GET', `/attachments/${id}/link`),
  emailAttach: (token, body) => call('POST', `/email-import/${token}/attach`, body),
  emailForget: (token) => call('DELETE', `/email-import/${token}`),
  linkAttachment: (id, taskId) => call('PUT', `/attachments/${id}/tasks/${taskId}`),
  unlinkAttachment: (id, taskId) => call('DELETE', `/attachments/${id}/tasks/${taskId}`),
  /** Sends one file as the raw request body; links it to taskId when given. */
  async uploadAttachment(file, taskId = null) {
    const res = await fetch(`/api/attachments${taskId ? `?task_id=${taskId}` : ''}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name || 'fichier') },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) onUnauthorized();
      throw new ApiError(res.status, data.error || (res.status === 413 ? 'Fichier trop volumineux.' : `Erreur ${res.status}`));
    }
    return data;
  },

  calendars: () => call('GET', '/calendars'),
  calendarEvents: () => call('GET', '/calendars/events'),
  createCalendar: (c) => call('POST', '/calendars', c),
  updateCalendar: (id, c) => call('PATCH', `/calendars/${id}`, c),
  syncCalendar: (id) => call('POST', `/calendars/${id}/sync`),
  deleteCalendar: (id) => call('DELETE', `/calendars/${id}`),

  taskFeed: () => call('GET', '/task-feed'),
  renewTaskFeed: () => call('POST', '/task-feed'),
  deleteTaskFeed: () => call('DELETE', '/task-feed'),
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
