import assert from 'node:assert/strict';
import { test } from 'node:test';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { EmailError, notesFromEmail, originalFilename, parseEmail } from '../src/email.js';
import { buildMsg } from './msgBuilder.js';

export const sampleMsg = (over = {}) => buildMsg({
  subject: 'RE: Devis maintenance 2027',
  body: 'Bonjour Julien,\r\nVoici le devis.',
  html: '<html><head><style>p{color:red}</style></head><body><div>Bonjour <b>Julien</b>,</div><table><tr><td>Total</td><td>1200 €</td></tr></table><img src="cid:logo1"><script>alert(1)</script></body></html>',
  fromName: 'Marie Durand',
  fromEmail: 'marie@exemple.fr',
  to: [{ name: 'Julien', email: 'julien@exemple.fr' }],
  date: new Date('2026-12-08T15:42:00Z'),
  attachments: [
    { name: 'Devis-2027.pdf', type: 'application/pdf', content: '%PDF-1.4 devis' },
    { name: 'image001.png', type: 'image/png', cid: 'logo1', content: 'PNGDATA' },
  ],
  ...over,
});

export const sampleEml = () => new MailComposer({
  from: 'Marie Durand <marie@exemple.fr>',
  to: 'Julien <julien@exemple.fr>',
  cc: 'paul@exemple.fr',
  subject: 'Planning chantier',
  date: new Date('2026-12-08T09:00:00Z'),
  text: 'Bonjour,\n\nLe planning est en PJ.',
  html: '<p>Bonjour,</p><p>Le planning est en <a href="https://exemple.fr/p" onclick="x()">PJ</a>.</p><img src="cid:sig@x">',
  attachments: [
    { filename: 'planning.xlsx', content: Buffer.from('XLSX'), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    { filename: 'sig.png', content: Buffer.from('PNG'), cid: 'sig@x' },
  ],
}).compile().build();

test('lit un .msg : objet, expéditeur, date, corps HTML et pièces jointes', async () => {
  const mail = await parseEmail(sampleMsg());
  assert.equal(mail.format, 'msg');
  assert.equal(mail.subject, 'RE: Devis maintenance 2027');
  assert.deepEqual(mail.from, { name: 'Marie Durand', email: 'marie@exemple.fr' });
  assert.deepEqual(mail.to, [{ name: 'Julien', email: 'julien@exemple.fr' }]);
  assert.equal(mail.date.toISOString(), '2026-12-08T15:42:00.000Z');
  assert.deepEqual(mail.attachments.map(({ index, filename, size, inline }) => ({ index, filename, size, inline })), [
    { index: 0, filename: 'Devis-2027.pdf', size: 14, inline: false },
    { index: 1, filename: 'image001.png', size: 7, inline: true },
  ]);
  assert.equal(mail.attachments[0].content.toString(), '%PDF-1.4 devis');
});

test('notes : en-tête De/À/Date/Objet puis corps nettoyé', async () => {
  const notes = notesFromEmail(await parseEmail(sampleMsg()));
  assert.match(notes, /^<blockquote><p><strong>De :<\/strong> Marie Durand &lt;marie@exemple.fr&gt;<br \/>/);
  assert.match(notes, /<strong>Date :<\/strong> 08\/12\/2026 16:42/);
  assert.match(notes, /<strong>Objet :<\/strong> RE: Devis maintenance 2027/);
  assert.match(notes, /<p>Bonjour <strong>Julien<\/strong>,<\/p>/);
  assert.match(notes, /Total\s+1200 €/);
  assert.doesNotMatch(notes, /script|alert|style|color|img|cid:/);
});

test('.msg sans HTML : le texte brut devient des paragraphes', async () => {
  const mail = await parseEmail(sampleMsg({ html: undefined, attachments: [] }));
  assert.match(notesFromEmail(mail), /<p>Bonjour Julien,<br \/>Voici le devis.<\/p>$/);
  assert.equal(mail.attachments.length, 0);
});

test('lit un .eml : destinataires, lien conservé sans JavaScript, image de signature repérée', async () => {
  const mail = await parseEmail(await sampleEml());
  assert.equal(mail.format, 'eml');
  assert.equal(mail.subject, 'Planning chantier');
  assert.deepEqual(mail.cc, [{ name: '', email: 'paul@exemple.fr' }]);
  assert.deepEqual(mail.attachments.map((a) => [a.filename, a.inline]).sort(), [['planning.xlsx', false], ['sig.png', true]]);
  const notes = notesFromEmail(mail);
  assert.match(notes, /<a href="https:\/\/exemple.fr\/p" target="_blank" rel="noopener noreferrer nofollow">PJ<\/a>/);
  assert.match(notes, /<strong>Cc :<\/strong> paul@exemple.fr/);
  assert.doesNotMatch(notes, /onclick/);
});

test('refuse ce qui n\'est pas un email', async () => {
  await assert.rejects(parseEmail(Buffer.from('%PDF-1.4 bonjour')), EmailError);
  await assert.rejects(parseEmail(Buffer.alloc(0)), EmailError);
});

test('nom du fichier d\'origine : reprend le nom déposé, sinon l\'objet', async () => {
  const mail = await parseEmail(sampleMsg());
  assert.equal(originalFilename(mail, 'RE Devis.msg'), 'RE Devis.msg');
  assert.equal(originalFilename(mail, ''), 'RE_ Devis maintenance 2027.msg');
});
