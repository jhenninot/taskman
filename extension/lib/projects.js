const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

/**
 * Fills a project <select>: « Sans projet » first, then one <optgroup> per client (by name, archived
 * clients after), then « Sans client ». Same order as the Taskman web app.
 */
export function fillProjectSelect(sel, projects, clients = []) {
  sel.replaceChildren(new Option('Sans projet', ''));
  if (!clients.length) {
    for (const p of projects) sel.appendChild(new Option(p.name, String(p.id)));
    return;
  }
  const ids = new Set(clients.map((c) => c.id));
  const groups = [...clients]
    .sort((a, b) => Number(a.archived) - Number(b.archived) || byName(a, b))
    .map((c) => ({ label: `${c.name}${c.archived ? ' (archivé)' : ''}`, projects: projects.filter((p) => p.client_id === c.id) }));
  groups.push({ label: 'Sans client', projects: projects.filter((p) => !ids.has(p.client_id)) });
  for (const g of groups) {
    if (!g.projects.length) continue;
    const group = sel.appendChild(Object.assign(document.createElement('optgroup'), { label: g.label }));
    for (const p of g.projects) group.appendChild(new Option(p.name, String(p.id)));
  }
}
