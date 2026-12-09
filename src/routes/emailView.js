import fs from 'node:fs';
import { Router } from 'express';
import sanitizeHtml from 'sanitize-html';
import { contentDisposition, detectMime, servedAs } from '../attachments.js';
import { EmailError, formatEmailDate, parseEmail } from '../email.js';
import { escapeHtml } from '../richtext.js';
import { notFound, parseId } from '../validate.js';

const EMAIL_TYPES = new Set(['message/rfc822', 'application/vnd.ms-outlook']);
export const isEmailAttachment = (a) => EMAIL_TYPES.has(a.mime) || /\.(msg|eml)$/i.test(a.name);

// Shown in a sandboxed frame: no scripts, no forms, pictures only from this server (no tracking pixels).
const CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'; "
  // allow-same-origin without allow-scripts: no script can run, but the email's pictures load with the session.
  + 'sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox';

const BODY_OPTIONS = {
  allowedTags: ['p', 'br', 'div', 'span', 'font', 'center', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup',
    'small', 'big', 'blockquote', 'pre', 'code', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'a', 'img'],
  allowedAttributes: {
    '*': ['style', 'align', 'valign', 'width', 'height', 'bgcolor', 'color', 'border', 'cellpadding', 'cellspacing',
      'colspan', 'rowspan', 'dir', 'face', 'size'],
    a: ['href', 'target', 'rel', 'style'],
    img: ['src', 'alt', 'width', 'height', 'style', 'border'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['data'] },
  nonTextTags: ['style', 'script', 'textarea', 'option', 'noscript', 'title', 'head', 'xml'],
  transformTags: {
    a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow' } }),
  },
};

const person = (p) => escapeHtml(p.name && p.email && p.name !== p.email ? `${p.name} <${p.email}>` : p.name || p.email);
const size = (n) => (n < 1024 ? `${n} o` : n < 1048576 ? `${Math.round(n / 1024)} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);

/** Email attachments (.msg/.eml) read inside the app: GET /:id/email and its parts. */
export function emailViewRoutes(db, store) {
  const router = Router();
  const getStmt = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?');

  async function load(req) {
    const a = getStmt.get(parseId(req.params.id), req.user.id);
    if (!a || !isEmailAttachment(a)) throw notFound('Email introuvable.');
    let buffer;
    try {
      buffer = await fs.promises.readFile(store.filePath(a));
    } catch {
      throw notFound('Fichier introuvable sur le disque.');
    }
    try {
      return { a, mail: await parseEmail(buffer) };
    } catch (err) {
      if (err instanceof EmailError) throw notFound(err.message);
      throw err;
    }
  }

  router.get('/:id/email', async (req, res) => {
    const { a, mail } = await load(req);
    const partUrl = (i) => `/api/attachments/${a.id}/email/parts/${i}`;
    const byCid = Object.fromEntries(mail.attachments.filter((p) => p.cid).map((p) => [p.cid, p.index]));
    let body;
    if (mail.html) {
      const html = mail.html.replace(/(["'])cid:([^"']+)\1/gi, (m, q, cid) => {
        const i = byCid[cid.replace(/^<|>$/g, '').toLowerCase()];
        return i === undefined ? m : `${q}${partUrl(i)}${q}`;
      });
      body = sanitizeHtml(html, {
        ...BODY_OPTIONS,
        exclusiveFilter: (f) => f.tag === 'img' && !/^(\/api\/attachments\/\d+\/email\/parts\/\d+|data:image\/)/.test(f.attribs.src ?? ''),
      });
    } else body = `<pre class="plain">${escapeHtml(mail.text)}</pre>`;

    const row = (label, value) => (value ? `<tr><th>${label}</th><td>${value}</td></tr>` : '');
    const files = mail.attachments.filter((p) => !p.inline); // signature logos and body pictures are not files to open
    const doc = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(mail.subject)}</title>
<style>
  body { margin: 0; font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1f2937; background: #fff; }
  .head { padding: 14px 18px; background: #f6f7fb; border-bottom: 1px solid #e5e7eb; }
  .head h1 { font-size: 17px; margin: 0 0 8px; }
  .head table { border-collapse: collapse; font-size: 13px; }
  .head th { text-align: left; color: #6b7280; font-weight: 500; padding: 1px 12px 1px 0; vertical-align: top; white-space: nowrap; }
  .files { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .files a { border: 1px solid #e5e7eb; background: #fff; border-radius: 6px; padding: 4px 8px; color: #1f2937; text-decoration: none; font-size: 13px; }
  .files a span { color: #6b7280; margin-left: 6px; }
  .body { padding: 16px 18px; overflow-x: auto; }
  .body img { max-width: 100%; height: auto; }
  .plain { white-space: pre-wrap; font: inherit; margin: 0; }
</style></head><body>
<div class="head"><h1>${escapeHtml(mail.subject || '(sans objet)')}</h1><table>
${row('De', person(mail.from))}${row('À', mail.to.map(person).join(', '))}${row('Cc', mail.cc.map(person).join(', '))}${row('Date', escapeHtml(formatEmailDate(mail.date)))}
</table>${files.length ? `<div class="files">${files.map((p) => `<a href="${partUrl(p.index)}?download=1" target="_blank" rel="noopener">📎 ${escapeHtml(p.filename)}<span>${size(p.size)}</span></a>`).join('')}</div>` : ''}</div>
<div class="body">${body}</div></body></html>`;
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cache-Control', 'private, no-cache');
    res.type('html').send(doc);
  });

  router.get('/:id/email/parts/:index', async (req, res) => {
    const { mail } = await load(req);
    const part = mail.attachments[Number(req.params.index)];
    if (!part) throw notFound('Pièce jointe introuvable dans l\'email.');
    const mime = detectMime(part.filename, part.contentType);
    const { type, inline } = servedAs(mime);
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', contentDisposition(part.filename, inline && req.query.download !== '1'));
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(part.content);
  });

  return router;
}
