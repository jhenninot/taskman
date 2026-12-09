// Builds minimal Outlook .msg files (CFB + MAPI property streams) for the tests,
// so that no real mailbox content has to be committed.
import CFB from 'cfb';

const utf16 = (s) => Buffer.from(`${s}`, 'utf16le');

// Property stream: header then 16-byte entries (tag, flags, value). Only fixed-size values here.
function propertyStream(headerSize, fixed) {
  const buf = Buffer.alloc(headerSize + 16 * fixed.length);
  fixed.forEach(({ tag, value }, i) => {
    const o = headerSize + 16 * i;
    buf.writeUInt32LE(tag, o);
    buf.writeUInt32LE(6, o + 4);
    if (typeof value === 'bigint') buf.writeBigUInt64LE(value, o + 8);
    else buf.writeUInt32LE(value, o + 8);
  });
  return buf;
}

const fileTime = (date) => BigInt(date.getTime()) * 10000n + 116444736000000000n;

export function buildMsg({ subject = '', body = '', html, fromName, fromEmail, to = [], date, attachments = [] }) {
  const cfb = CFB.utils.cfb_new();
  const add = (path, content) => CFB.utils.cfb_add(cfb, path, content);
  const str = (prefix, id, value) => add(`${prefix}__substg1.0_${id}001F`, utf16(value));
  const fixed = [];
  str('/', '0037', subject);
  str('/', '1000', body);
  if (html !== undefined) add('/__substg1.0_10130102', Buffer.from(html, 'utf8'));
  if (fromName) str('/', '0C1A', fromName);
  if (fromEmail) { str('/', '0C1F', fromEmail); str('/', '5D01', fromEmail); }
  str('/', '0E04', to.map((r) => r.name).join('; '));
  if (date) fixed.push({ tag: 0x0E060040, value: fileTime(date) });
  to.forEach((r, i) => {
    const p = `/__recip_version1.0_#${String(i).padStart(8, '0')}/`;
    str(p, '3001', r.name);
    str(p, '39FE', r.email);
    add(`${p}__properties_version1.0`, propertyStream(8, [{ tag: 0x0C150003, value: 1 }]));
  });
  attachments.forEach((a, i) => {
    const p = `/__attach_version1.0_#${String(i).padStart(8, '0')}/`;
    str(p, '3707', a.name);
    str(p, '3704', a.name.slice(0, 12));
    if (a.type) str(p, '370E', a.type);
    if (a.cid) str(p, '3712', a.cid);
    add(`${p}__substg1.0_37010102`, Buffer.from(a.content));
    add(`${p}__properties_version1.0`, propertyStream(8, [
      { tag: 0x37050003, value: 1 },
      ...(a.hidden ? [{ tag: 0x7FFE000B, value: 1 }] : []),
    ]));
  });
  const header = Buffer.alloc(32);
  header.writeUInt32LE(to.length, 16); header.writeUInt32LE(attachments.length, 20);
  header.writeUInt32LE(to.length, 24); header.writeUInt32LE(attachments.length, 28);
  add('/__properties_version1.0', Buffer.concat([header, propertyStream(0, fixed)]));
  add('/__nameid_version1.0/__substg1.0_00020102', Buffer.alloc(0));
  CFB.utils.cfb_del(cfb, '/\u0001Sh33tJ5');
  return Buffer.from(CFB.write(cfb, { type: 'buffer' }));
}
