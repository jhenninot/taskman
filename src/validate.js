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
