import MailComposer from 'nodemailer/lib/mail-composer/index.js';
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
