/** Short label for a task link: the ticket key for Jira-like URLs, otherwise the host name. */
export function linkLabel(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  const key = /\/browse\/([A-Z][A-Z0-9_]+-\d+)/.exec(url.pathname)?.[1]
    ?? url.searchParams.get('selectedIssue')
    ?? /\/(?:issues|pull)\/(\d+)$/.exec(url.pathname)?.[1]?.replace(/^/, '#');
  return key || url.hostname.replace(/^www\./, '');
}

/** Plain-text preview of the rich notes, for one-line summaries in lists and cards. */
export function notesPreview(html) {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|li|h2|h3)>/g, ' </$1>'), 'text/html');
  return doc.body.textContent.replace(/\s+/g, ' ').trim();
}

/** Splits a text around its web addresses: [{ text, href? }]. Closing punctuation stays out of the link. */
export function splitUrls(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"«»]+/gi)) {
    let url = m[0].replace(/[.,;:!?'’…]+$/, '');
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
    if (!URL.canParse(url)) continue;
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: url, href: url });
    last = m.index + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** Notes for reading: web addresses typed as plain text become links too. */
export function notesWithLinks(html) {
  if (!html) return '';
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('a')) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts = splitUrls(node.data);
    if (!parts.some((p) => p.href)) continue;
    node.replaceWith(...parts.map((p) => {
      if (!p.href) return p.text;
      const a = document.createElement('a');
      Object.assign(a, { href: p.href, target: '_blank', rel: 'noopener noreferrer nofollow', textContent: p.text });
      return a;
    }));
  }
  return body.innerHTML;
}
