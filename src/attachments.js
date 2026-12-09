import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { getSetting, setSetting } from './db.js';

/** Extension → MIME, used when the browser sends no useful type. */
const MIME_BY_EXT = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  pdf: 'application/pdf',
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', xml: 'application/xml',
  rtf: 'application/rtf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  zip: 'application/zip', gpx: 'application/gpx+xml', eml: 'message/rfc822', msg: 'application/vnd.ms-outlook',
};

/** Types shown inside the app. Everything else is always downloaded, never rendered by the browser. */
const INLINE_IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);
const TEXT_TYPES = new Set(['text/plain', 'text/x-log', 'text/markdown', 'text/csv', 'application/json', 'application/xml', 'application/gpx+xml']);
const DOC_TYPES = /^(text\/|application\/(msword|rtf|json|xml|vnd\.openxmlformats|vnd\.ms-|vnd\.oasis\.opendocument))/;

export const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? '').toLowerCase();

/** Keeps a displayable file name: no path, no control characters, at most 200 characters. */
export function cleanFileName(raw) {
  let name = String(raw ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name || name === '.' || name === '..') name = 'fichier';
  if (name.length > 200) {
    const ext = extOf(name);
    name = ext ? `${name.slice(0, 199 - ext.length)}.${ext}` : name.slice(0, 200);
  }
  return name;
}

export function detectMime(name, declared) {
  const type = String(declared ?? '').split(';')[0].trim().toLowerCase();
  if (type && type !== 'application/octet-stream' && /^[a-z]+\/[a-z0-9.+-]+$/.test(type)) return type;
  return MIME_BY_EXT[extOf(name)] ?? 'application/octet-stream';
}

export function kindOf(mime) {
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (DOC_TYPES.test(mime)) return 'doc';
  return 'other';
}

/** How a file is served: { type, inline }. Only safe types are rendered by the browser. */
export function servedAs(mime) {
  if (INLINE_IMAGES.has(mime) || mime === 'application/pdf') return { type: mime, inline: true };
  if (TEXT_TYPES.has(mime)) return { type: 'text/plain; charset=utf-8', inline: true };
  return { type: mime, inline: false };
}

/** RFC 6266 header with an ASCII fallback and the UTF-8 name. */
export function contentDisposition(name, inline) {
  const ascii = name.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '_') || 'fichier';
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Storage on disk: originals in <dir>/<key>, thumbnails in <dir>/thumbs/<key>.webp. */
export function attachmentStore(db, { dir, maxBytes }) {
  fs.mkdirSync(path.join(dir, 'thumbs'), { recursive: true });
  const filePath = (a) => path.join(dir, a.storage_key);
  const thumbPath = (a) => path.join(dir, 'thumbs', `${a.storage_key}.webp`);

  /**
   * Streams the request body to disk. Throws { status: 413 } past maxBytes.
   * Returns { key, size }.
   */
  async function receive(req) {
    const declared = Number(req.headers['content-length']);
    if (declared > maxBytes) throw Object.assign(new Error(tooBig(maxBytes)), { status: 413 });
    const key = crypto.randomUUID();
    const target = path.join(dir, key);
    let size = 0;
    const hash = crypto.createHash('sha256');
    const counter = async function* (source) {
      for await (const chunk of source) {
        size += chunk.length;
        hash.update(chunk);
        if (size > maxBytes) throw Object.assign(new Error(tooBig(maxBytes)), { status: 413 });
        yield chunk;
      }
    };
    try {
      await pipeline(req, counter, fs.createWriteStream(target, { flags: 'wx' }));
    } catch (err) {
      fs.rmSync(target, { force: true });
      if (err.status === 413) req.resume();
      throw err.status ? err : Object.assign(new Error('Envoi interrompu.'), { status: 400 });
    }
    if (size === 0) {
      fs.rmSync(target, { force: true });
      throw Object.assign(new Error('Fichier vide.'), { status: 400 });
    }
    return { key, size, sha256: hash.digest('hex') };
  }

  /** Reads image dimensions and writes a 480 px WebP thumbnail. Returns { width, height, has_thumb }. */
  async function makeThumb(key, mime) {
    if (!mime.startsWith('image/')) return { width: null, height: null, has_thumb: 0 };
    try {
      const { default: sharp } = await import('sharp');
      const src = path.join(dir, key);
      const meta = await sharp(src, { limitInputPixels: 100_000_000 }).metadata();
      const swap = meta.orientation >= 5;
      await sharp(src, { limitInputPixels: 100_000_000, animated: false })
        .rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 })
        .toFile(path.join(dir, 'thumbs', `${key}.webp`));
      return { width: (swap ? meta.height : meta.width) ?? null, height: (swap ? meta.width : meta.height) ?? null, has_thumb: 1 };
    } catch {
      return { width: null, height: null, has_thumb: 0 };
    }
  }

  function remove(a) {
    fs.rmSync(filePath(a), { force: true });
    fs.rmSync(thumbPath(a), { force: true });
  }

  /** Short-lived signed URLs, for opening a file outside the session (Android app, external viewer). */
  let secret = getSetting(db, 'file_link_secret');
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    setSetting(db, 'file_link_secret', secret);
  }
  const sign = (id, exp) => crypto.createHmac('sha256', secret).update(`${id}.${exp}`).digest('base64url');
  function signedPath(a, ttlSeconds = 600) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    return `/api/files/${a.id}/${exp}/${sign(a.id, exp)}/${encodeURIComponent(a.name)}`;
  }
  function verify(id, exp, sig) {
    if (!/^\d+$/.test(String(exp)) || Number(exp) < Date.now() / 1000) return false;
    const expected = Buffer.from(sign(id, Number(exp)));
    const got = Buffer.from(String(sig));
    return expected.length === got.length && crypto.timingSafeEqual(expected, got);
  }

  /** Inserts the row for a file already on disk (under `key`), with its thumbnail; links it to taskId. */
  async function register({ userId, name, mime, key, size, sha256 = null, taskId = null }) {
    const thumb = await makeThumb(key, mime);
    return db.transaction(() => {
      // Ids are never reused (migration v7): browsers cache files by id.
      const last = Number(getSetting(db, 'attachment_last_id') ?? 0);
      const id = Math.max(last, db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM attachments').get().n) + 1;
      setSetting(db, 'attachment_last_id', String(id));
      const info = db.prepare(`INSERT INTO attachments (id, user_id, name, mime, kind, size, storage_key, width, height, has_thumb, sha256)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, userId, name, mime, kindOf(mime), size, key, thumb.width, thumb.height, thumb.has_thumb, sha256);
      if (taskId) db.prepare('INSERT OR IGNORE INTO task_attachments (task_id, attachment_id) VALUES (?, ?)').run(taskId, info.lastInsertRowid);
      return Number(info.lastInsertRowid);
    })();
  }

  /**
   * Saves a file held in memory (e.g. extracted from an e-mail) and returns the new attachment id.
   * The caller checks that taskId belongs to userId. Throws { status: 413 } past maxBytes.
   */
  async function saveBuffer({ userId, buffer, name, mime, taskId = null }) {
    if (buffer.length > maxBytes) throw Object.assign(new Error(tooBig(maxBytes)), { status: 413 });
    if (!buffer.length) throw Object.assign(new Error('Fichier vide.'), { status: 400 });
    const clean = cleanFileName(name);
    const key = crypto.randomUUID();
    fs.writeFileSync(path.join(dir, key), buffer, { flag: 'wx' });
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return register({ userId, name: clean, mime: detectMime(clean, mime), key, size: buffer.length, sha256, taskId });
  }

  /** Hashes files stored before v9 (in the background, one at a time). */
  async function backfillHashes() {
    const rows = db.prepare('SELECT id, storage_key FROM attachments WHERE sha256 IS NULL').all();
    const set = db.prepare('UPDATE attachments SET sha256 = ? WHERE id = ?');
    for (const r of rows) {
      try {
        const hash = crypto.createHash('sha256');
        for await (const chunk of fs.createReadStream(path.join(dir, r.storage_key))) hash.update(chunk);
        set.run(hash.digest('hex'), r.id);
      } catch {
        // Missing file: leave it unhashed.
      }
    }
  }
  const hashed = backfillHashes();

  return { dir, maxBytes, hashed, filePath, thumbPath, receive, makeThumb, register, saveBuffer, remove, signedPath, verify };
}

const tooBig = (max) => `Fichier trop volumineux (${Math.round(max / 1024 / 1024)} Mo max).`;
