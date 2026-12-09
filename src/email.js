// Reads an email dropped from Outlook: .msg (Outlook classique, Windows) or .eml
// (nouvel Outlook / Outlook Web, Thunderbird, Apple Mail...). Returns a neutral shape used
// to create a task (subject, notes) and to pick the attachments to keep.
import msgreader from '@kenjiuno/msgreader';
import decompressrtf from '@kenjiuno/decompressrtf';
import iconv from 'iconv-lite';
import { simpleParser } from 'mailparser';
import { deEncapsulateSync } from 'rtf-stream-parser';
import sanitizeHtml from 'sanitize-html';
import { escapeHtml, plainTextToHtml, sanitizeNotes } from './richtext.js';

const MsgReader = msgreader.default ?? msgreader;
const { decompressRTF } = decompressrtf;

const CFB_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const MAX_NOTES = 95_000; // tasks accept 100 000 characters of notes

export class EmailError extends Error {}

export const isMsg = (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(CFB_MAGIC);

/** Parses a .msg or .eml buffer. Throws EmailError when it is neither. */
export async function parseEmail(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new EmailError('Fichier vide.');
  if (isMsg(buffer)) return parseMsg(buffer);
  // An .eml is plain text with at least one header line before the body.
  const head = buffer.subarray(0, 4096).toString('latin1');
  if (!/^[\x21-\x39\x3b-\x7e]+:/m.test(head) || !/^(from|subject|date|to|received|message-id|mime-version|return-path):/im.test(head)) {
    throw new EmailError('Ce fichier n\'est pas un email (.msg ou .eml).');
  }
  return parseEml(buffer);
}

function parseMsg(buffer) {
  let reader;
  let data;
  try {
    reader = new MsgReader(buffer);
    data = reader.getFileData();
  } catch {
    throw new EmailError('Email Outlook (.msg) illisible.');
  }
  if (data.error || data.dataType !== 'msg') throw new EmailError('Ce fichier Outlook n\'est pas un email.');

  let html = data.bodyHtml || (data.html ? Buffer.from(data.html).toString('utf8') : '');
  if (!html && data.compressedRtf) html = htmlFromRtf(data.compressedRtf);

  const people = (type) => (data.recipients ?? [])
    .filter((r) => (r.recipType ?? 'to') === type)
    .map((r) => ({ name: r.name ?? '', email: r.smtpAddress || r.email || '' }));

  const attachments = [];
  for (const att of data.attachments ?? []) {
    // Embedded emails (an email forwarded as attachment) have no file content of their own.
    if (att.innerMsgContent) continue;
    let content;
    try {
      content = Buffer.from(reader.getAttachment(att).content ?? []);
    } catch {
      continue;
    }
    attachments.push({
      filename: att.fileName || att.fileNameShort || `piece-jointe-${attachments.length + 1}`,
      contentType: att.attachMimeTag || '',
      content,
      cid: att.pidContentId || '',
      hidden: Boolean(att.attachmentHidden),
    });
  }

  const date = data.messageDeliveryTime || data.clientSubmitTime || data.creationTime;
  return finish({
    format: 'msg',
    subject: data.subject ?? '',
    from: { name: data.senderName ?? '', email: data.senderSmtpAddress || data.senderEmail || '' },
    to: people('to'),
    cc: people('cc'),
    date: date ? new Date(date) : null,
    html,
    text: data.body ?? '',
    attachments,
  });
}

function htmlFromRtf(compressed) {
  try {
    const rtf = Buffer.from(decompressRTF([...compressed]));
    const result = deEncapsulateSync(rtf, { decode: iconv.decode });
    return result.mode === 'html' ? String(result.text) : '';
  } catch {
    return '';
  }
}

async function parseEml(buffer) {
  let mail;
  try {
    mail = await simpleParser(buffer, { skipTextToHtml: true, skipImageLinks: true });
  } catch {
    throw new EmailError('Email (.eml) illisible.');
  }
  const people = (field) => (Array.isArray(field) ? field : field ? [field] : [])
    .flatMap((a) => a.value ?? [])
    .map((v) => ({ name: v.name ?? '', email: v.address ?? '' }));
  const from = people(mail.from)[0] ?? { name: '', email: '' };
  return finish({
    format: 'eml',
    subject: mail.subject ?? '',
    from,
    to: people(mail.to),
    cc: people(mail.cc),
    date: mail.date ?? null,
    html: typeof mail.html === 'string' ? mail.html : '',
    text: mail.text ?? '',
    attachments: (mail.attachments ?? []).map((a, i) => ({
      filename: a.filename || `piece-jointe-${i + 1}`,
      contentType: a.contentType || '',
      content: a.content,
      cid: a.cid || '',
      hidden: false,
      related: Boolean(a.related),
    })),
  });
}

function finish(mail) {
  const referenced = new Set([...mail.html.matchAll(/cid:([^"'\s)>]+)/gi)].map((m) => m[1].toLowerCase()));
  mail.attachments = mail.attachments.map((a, index) => ({
    index,
    filename: cleanFilename(a.filename),
    contentType: a.contentType,
    size: a.content.length,
    content: a.content,
    // Pictures shown inside the email body (signature logos...): offered, but unchecked.
    cid: a.cid.replace(/^<|>$/g, '').toLowerCase(),
    // Shown inside the email body (pictures, signature logos): kept in the notes, not offered as files.
    inBody: a.cid !== '' && referenced.has(a.cid.replace(/^<|>$/g, '').toLowerCase()),
    inline: a.hidden || a.related || (a.cid !== '' && referenced.has(a.cid.replace(/^<|>$/g, '').toLowerCase())),
  }));
  mail.date = mail.date && !Number.isNaN(mail.date.getTime()) ? mail.date : null;
  mail.subject = mail.subject.replace(/\s+/g, ' ').trim();
  return mail;
}

const cleanFilename = (name) => name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim().slice(0, 200) || 'piece-jointe';

// Email HTML is mostly layout tables and divs: keep the text and its line breaks,
// then let the notes sanitizer reduce it to what the editor supports.
function emailHtmlToNotes(html) {
  const flat = sanitizeHtml(html.replace(/<\/t[dh]>/gi, ' $&'), {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'code', 'pre', 'blockquote',
      'h2', 'h3', 'ul', 'ol', 'li', 'a', 'hr', 'div', 'tr', 'img'],
    allowedAttributes: { a: ['href'], img: ['src', 'alt', 'width', 'height'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    nonTextTags: ['style', 'script', 'textarea', 'option', 'noscript', 'title', 'head', 'xml'],
    transformTags: { h1: 'h2', h4: 'h3', h5: 'h3', h6: 'h3' },
  });
  // Layout blocks become paragraphs; then drop the paragraphs left with nothing but spaces and
  // line breaks (spacer cells, empty divs), which otherwise show as large blank areas.
  let out = flat
    .replace(/<(div|tr)>/g, '<p>').replace(/<\/(div|tr)>/g, '</p>')
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/(<br \/>\s*){3,}/g, '<br /><br />');
  return dropEmptyParagraphs(out);
}

const EMPTY_P = /<p>(?:\s|<br \/>|<(strong|em|u|s)>\s*<\/\1>)*<\/p>/g;
function dropEmptyParagraphs(html) {
  let out = html;
  for (let i = 0; i < 5 && out.match(EMPTY_P); i++) out = out.replace(EMPTY_P, '');
  return out.replace(/<p>(?:\s|<br \/>)+/g, '<p>').replace(/(?:\s|<br \/>)+<\/p>/g, '</p>');
}

const formatPerson = (p) => (p.name && p.email && p.name !== p.email ? `${p.name} <${p.email}>` : p.name || p.email);

export function formatEmailDate(date) {
  return date ? new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date) : '';
}

/** Notes for a task created from the email: a header block (De, À, Date, Objet) then the body. */
export function notesFromEmail(mail, imageUrls = {}) {
  const line = (label, value) => (value ? `<strong>${label} :</strong> ${escapeHtml(value)}` : '');
  const header = [
    line('De', formatPerson(mail.from)),
    line('À', mail.to.map(formatPerson).join(', ')),
    line('Cc', mail.cc.map(formatPerson).join(', ')),
    line('Date', formatEmailDate(mail.date)),
    line('Objet', mail.subject),
  ].filter(Boolean).join('<br>');
  const html = mail.html.replace(/(["'])cid:([^"']+)\1/gi, (m, q, cid) => {
    const url = imageUrls[cid.replace(/^<|>$/g, '').toLowerCase()];
    return url ? `${q}${url}${q}` : m;
  });
  const body = html ? emailHtmlToNotes(html) : plainTextToHtml(mail.text);
  const notes = dropEmptyParagraphs(sanitizeNotes(`<blockquote><p>${header}</p></blockquote>${body}`));
  return notes.length > MAX_NOTES ? sanitizeNotes(notes.slice(0, MAX_NOTES)) : notes;
}

/** File name for the original email kept as an attachment. */
export function originalFilename(mail, uploadedName) {
  const ext = mail.format === 'msg' ? '.msg' : '.eml';
  const base = (uploadedName || '').replace(/\.(msg|eml)$/i, '').trim() || mail.subject || 'email';
  return cleanFilename(base).slice(0, 150) + ext;
}
