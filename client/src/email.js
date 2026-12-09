/** Emails dragged from Outlook (classique → .msg) or saved from the new Outlook / Outlook Web (.eml). */
export const isEmailFile = (f) => /\.(msg|eml)$/i.test(f?.name ?? '')
  || ['message/rfc822', 'application/vnd.ms-outlook'].includes(f?.type);

/** Sends the email file to the server, which reads it and keeps it 30 minutes for the next step. */
export async function readEmail(file) {
  const res = await fetch('/api/email-import', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name || 'email') },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}
