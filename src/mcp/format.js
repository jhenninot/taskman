import { marked } from 'marked';
import TurndownService from 'turndown';

const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
// Default list items are "-   item" (3 spaces): use a single space.
turndown.addRule('listItem', {
  filter: 'li',
  replacement(content, node) {
    const parent = node.parentNode;
    const prefix = parent.nodeName === 'OL' ? `${Array.prototype.indexOf.call(parent.children, node) + 1}. ` : '- ';
    const body = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n  ');
    return prefix + body + (node.nextSibling && !/\n$/.test(body) ? '\n' : '');
  },
});

/** Markdown (or simple HTML) written by Claude -> HTML for the notes editor (sanitized by the API). */
export const markdownToHtml = (md) => (md && md.trim() ? marked.parse(md, { async: false, gfm: true, breaks: true }) : '');

/** Stored notes HTML -> Markdown, easier for Claude to read. */
export const htmlToMarkdown = (html) => (html ? turndown.turndown(html) : '');

const pad = (n) => String(n).padStart(2, '0');

/** ISO -> "AAAA-MM-JJTHH:MM" in the server time zone (TZ, Europe/Paris in the container). */
export function toLocal(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Local date-time from Claude -> ISO UTC. A date without time means 09:00 local
 * (new Date('AAAA-MM-JJ') alone would be UTC midnight). '' or null clears the date.
 */
export function fromLocal(value) {
  if (value === null || value === undefined || value === '') return value === undefined ? undefined : null;
  const v = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T09:00` : value;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`Date invalide : « ${value} ». Format attendu : AAAA-MM-JJTHH:MM.`);
  return d.toISOString();
}
