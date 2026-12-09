import sanitizeHtml from 'sanitize-html';

// What the notes editor can produce. Anything else (scripts, styles, event handlers,
// javascript: URLs...) is stripped before it reaches the database.
// Pictures in notes: only the user's own attachments (images kept from an email body).
export const NOTE_IMAGE_SRC = /^\/api\/attachments\/\d+\/file$/;
const dimension = (v) => (/^\d{1,4}$/.test(String(v ?? '')) ? String(v) : undefined);

const OPTIONS = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'code', 'pre', 'blockquote',
    'h2', 'h3', 'ul', 'ol', 'li', 'a', 'hr', 'img'],
  // target/rel are set by transformTags below, whatever the input said.
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'] },
  exclusiveFilter: (frame) => frame.tag === 'img' && !NOTE_IMAGE_SRC.test(frame.attribs.src ?? ''),
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  transformTags: {
    b: 'strong',
    i: 'em',
    a: (tagName, attribs) => ({
      tagName,
      attribs: { href: attribs.href, target: '_blank', rel: 'noopener noreferrer nofollow' },
    }),
    img: (tagName, attribs) => ({
      tagName,
      attribs: Object.fromEntries(Object.entries({
        src: attribs.src, alt: attribs.alt ?? '', width: dimension(attribs.width), height: dimension(attribs.height),
      }).filter(([, v]) => v !== undefined)),
    }),
  },
};

export function sanitizeNotes(html) {
  const clean = sanitizeHtml(html, OPTIONS);
  // An editor left empty produces "<p></p>": store it as no notes.
  return clean.replace(/<p><\/p>/g, '').trim() === '' ? '' : clean;
}

export const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const LINKS_HEADING = '<h3>Liens</h3>';

/**
 * Adds a link to the « Liens » list that ends the notes, creating that list when the notes
 * do not end with one. Returns sanitized HTML.
 */
export function appendLinkToNotes(notes, url, title) {
  const item = `<li><a href="${escapeHtml(url)}">${escapeHtml(title)}</a></li>`;
  const html = notes ?? '';
  const at = html.lastIndexOf(LINKS_HEADING + '<ul>');
  const tail = at >= 0 ? html.slice(at) : '';
  if (at >= 0 && tail.endsWith('</ul>') && tail.indexOf('</ul>') === tail.length - 5) {
    return sanitizeNotes(html.slice(0, -5) + item + '</ul>');
  }
  return sanitizeNotes(`${html}${LINKS_HEADING}<ul>${item}</ul>`);
}

/** Converts the plain-text notes written before the rich editor into HTML paragraphs. */
export function plainTextToHtml(text) {
  if (!text || !text.trim()) return '';
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Validates the task link: an absolute http(s) URL, or empty. */
export function normalizeLink(value) {
  const v = value.trim();
  if (!v) return '';
  let url;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}
