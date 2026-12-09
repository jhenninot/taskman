import { File, FileArchive, FileCode, FileSpreadsheet, FileText, Image, Mail } from 'lucide-vue-next';
import { reactive } from 'vue';
import { api } from './api.js';
import { isNative, nativeCall } from './native.js';

export const KINDS = [
  { key: 'image', label: 'Images', icon: Image },
  { key: 'pdf', label: 'PDF', icon: FileText },
  { key: 'doc', label: 'Documents', icon: FileSpreadsheet },
  { key: 'other', label: 'Autres', icon: File },
];

export const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name ?? '')?.[1] ?? '').toUpperCase();

/** Tile look for a file without thumbnail: { icon, bg, fg, label }. */
export function fileLook(a) {
  const ext = extOf(a.name);
  if (/^(MSG|EML)$/.test(ext) || ['message/rfc822', 'application/vnd.ms-outlook'].includes(a.mime)) return { icon: Mail, bg: '#e0f2fe', fg: '#0369a1', label: ext || 'EMAIL' };
  if (a.kind === 'pdf') return { icon: FileText, bg: '#fee2e2', fg: '#b91c1c', label: 'PDF' };
  if (a.kind === 'image') return { icon: Image, bg: '#e0e7ff', fg: '#4338ca', label: ext || 'IMAGE' };
  if (/^(XLSX?|ODS|CSV)$/.test(ext)) return { icon: FileSpreadsheet, bg: '#dcfce7', fg: '#15803d', label: ext };
  if (/^(DOCX?|ODT|RTF)$/.test(ext)) return { icon: FileText, bg: '#dbeafe', fg: '#1d4ed8', label: ext };
  if (/^(ZIP|7Z|RAR|GZ|TAR)$/.test(ext)) return { icon: FileArchive, bg: '#fef3c7', fg: '#b45309', label: ext };
  if (a.kind === 'doc') return { icon: FileCode, bg: '#f3f4f6', fg: '#4b5563', label: ext || 'TEXTE' };
  return { icon: File, bg: '#f3f4f6', fg: '#4b5563', label: ext || 'FICHIER' };
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} Mo`;
}

export const formatDay = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });

const TYPE_LABELS = { image: '', pdf: 'PDF', doc: '', other: '' };
/** « PNG · 412 Ko » */
export const fileMeta = (a) => `${TYPE_LABELS[a.kind] || extOf(a.name) || 'Fichier'} · ${formatSize(a.size)}`;

export const fileUrl = (a, download = false) => `/api/attachments/${a.id}/file${download ? '?download=1' : ''}`;
export const thumbUrl = (a) => `/api/attachments/${a.id}/thumb`;

export const isEmail = (a) => ['message/rfc822', 'application/vnd.ms-outlook'].includes(a.mime) || /\.(msg|eml)$/i.test(a.name ?? '');

/** What the frame of the preview loads: emails are shown as a page (header, body, attachments). */
export const previewUrl = (a) => (isEmail(a) ? `/api/attachments/${a.id}/email` : fileUrl(a));

/** What the preview can show inside the app. */
export function previewMode(a) {
  if (isEmail(a)) return 'frame';
  if (a.kind === 'image' && a.has_thumb && a.mime !== 'image/svg+xml' && !/hei[cf]|tiff/.test(a.mime)) return 'image';
  if (a.kind === 'pdf') return isNative() ? 'none' : 'frame';
  if (/^text\/|json|xml/.test(a.mime) && !/html|svg/.test(a.mime)) return 'frame';
  return 'none';
}

/**
 * Opens (or downloads) the file in a new tab. In the Android app, the file goes to the phone's
 * default app through a short-lived signed link, since the app's web view cannot show PDFs.
 */
export async function openAttachment(a, { download = false } = {}) {
  if (isNative()) {
    const { url } = await api.attachmentLink(a.id);
    try {
      await nativeCall('openExternal', { url: `${location.origin}${url}${download ? '?download=1' : ''}` });
    } catch (e) {
      if (/not implemented|n'est pas|not available/i.test(e.message ?? '')) {
        throw new Error('Mettez à jour l’application Android pour ouvrir ce fichier (Réglages › Application Android).');
      }
      throw e;
    }
    return;
  }
  if (download) {
    const link = document.createElement('a');
    link.href = fileUrl(a, true);
    link.download = a.name;
    link.click();
  } else window.open(fileUrl(a), '_blank', 'noopener');
}

/** Files from a paste or drop event. Pasted screenshots get a dated name instead of « image.png ». */
export function filesFromEvent(event) {
  const list = event.clipboardData?.files ?? event.dataTransfer?.files;
  if (!list?.length) return [];
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', 'h');
  return [...list].map((f, i) => (event.clipboardData && /^image\.(png|jpe?g|gif|webp)$/i.test(f.name)
    ? new window.File([f], `capture-${stamp}${i ? `-${i + 1}` : ''}.${f.name.split('.').pop()}`, { type: f.type })
    : f));
}

export const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');

/**
 * Files dragged from the computer onto a task (list row, Kanban card, dashboard row: any element with
 * `data-file-task="<id>"`). `over` holds the task id under the pointer, for highlighting.
 */
export const fileDrag = reactive({ active: false, over: null, zone: null });

/**
 * `onZone(name, files)` receives drops on elements with `data-drop-zone="<name>"`
 * (the « Créer une tâche » / « Joindre à une tâche » zones shown for emails).
 */
export function installFileDrop({ onTask, onElsewhere, onZone = () => {} }) {
  let leaveTimer = null;
  const target = (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-file-task], [data-file-zone], [data-drop-zone]') : null;
    if (!el) return { task: null, zone: false, named: null };
    return {
      task: el.dataset.fileTask ? Number(el.dataset.fileTask) : null,
      zone: el.hasAttribute('data-file-zone'),
      named: el.dataset.dropZone ?? null,
    };
  };
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // never let the browser open the file in place of the app
    clearTimeout(leaveTimer);
    const { task, zone, named } = target(e);
    fileDrag.active = true;
    fileDrag.over = zone ? null : task;
    fileDrag.zone = named;
    // Always 'copy': with 'move', Outlook classique deletes the email it was dragged from.
    e.dataTransfer.dropEffect = task || zone || named || onElsewhere() ? 'copy' : 'none';
  });
  document.addEventListener('dragleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => Object.assign(fileDrag, { active: false, over: null, zone: null }), 80);
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    Object.assign(fileDrag, { active: false, over: null, zone: null });
    const { task, zone, named } = target(e);
    if (zone) return; // the zone (task editor) handles its own drop
    const files = filesFromEvent(e);
    if (named) onZone(named, files);
    else if (task) onTask(task, files);
    else onElsewhere()?.(files);
  });
}
