import { normalizeLink } from './richtext.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'Introuvable.') => new HttpError(404, msg);

export function parseId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
}

export function optionalString(body, key, { max = 10_000 } = {}) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v === null) return '';
  if (typeof v !== 'string') throw badRequest(`« ${key} » doit être une chaîne.`);
  if (v.length > max) throw badRequest(`« ${key} » est trop long (${max} caractères max).`);
  return v;
}

export function requiredTitle(value, key = 'title', max = 500) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`« ${key} » est obligatoire.`);
  if (value.length > max) throw badRequest(`« ${key} » est trop long (${max} caractères max).`);
  return value.trim();
}

/** Returns an ISO UTC string, null to clear, or undefined when absent. */
export function optionalDate(body, key) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (typeof v !== 'string' || Number.isNaN(d.getTime())) throw badRequest(`« ${key} » n'est pas une date valide.`);
  return d.toISOString();
}

const pad2 = (n) => String(n).padStart(2, '0');
/** 'AAAA-MM-JJ' of a Date, in the server time zone (TZ = Europe/Paris in the container). */
export const localDayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/**
 * A due day « AAAA-MM-JJ ». A full date-time (older clients) is accepted and reduced to its day,
 * in the server time zone. undefined when absent, null to clear, 400 when invalid.
 */
export function optionalDay(body, key) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v === null || v === '') return null;
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (localDayKey(d) === v) return v;
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(v)) {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) return localDayKey(d);
    }
  }
  throw badRequest(`« ${key} » doit être une date AAAA-MM-JJ.`);
}

/** Reminder hour on the due day (0 to 23), null for no reminder. */
export function optionalHour(body, key) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 23) throw badRequest(`« ${key} » doit être une heure entre 0 et 23.`);
  return n;
}

export function optionalMinutes(body, key) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 60 * 24 * 30) throw badRequest(`« ${key} » doit être un nombre de minutes entre 0 et 43200.`);
  return n;
}

export function optionalColor(body, key) {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw badRequest(`« ${key} » doit être une couleur #rrggbb.`);
  return v.toLowerCase();
}

export function optionalLink(body, key) {
  const v = optionalString(body, key, { max: 2000 });
  if (v === undefined) return undefined;
  const link = normalizeLink(v);
  if (link === null) throw badRequest(`« ${key} » doit être une adresse http(s) complète, par ex. https://…`);
  return link;
}
