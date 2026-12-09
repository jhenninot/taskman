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
