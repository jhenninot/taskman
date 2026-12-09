export const CLIENT_COLORS = ['#475569', '#d97706', '#7c3aed', '#0891b2', '#059669', '#dc2626', '#db2777', '#2563eb', '#65a30d'];

const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

/**
 * Projects grouped by client, for the menu and the dashboard: active clients by name, then archived
 * clients, then a "Sans client" group (client: null). Clients without projects are left out.
 */
export function groupByClient(projects, clients) {
  const ids = new Set(clients.map((c) => c.id));
  const groups = [...clients]
    .sort((a, b) => Number(a.archived) - Number(b.archived) || byName(a, b))
    .map((client) => ({ client, projects: projects.filter((p) => p.client_id === client.id) }))
    .filter((g) => g.projects.length);
  const orphans = projects.filter((p) => !ids.has(p.client_id));
  if (orphans.length) groups.push({ client: null, projects: orphans });
  return groups;
}

/**
 * Projects and tasks kept by the dashboard client filter: 'all', 'none' (projects without client and
 * tasks outside any project) or a client id.
 */
export function filterByClient(projects, tasks, filter) {
  if (filter === 'all') return { projects, tasks };
  const kept = projects.filter((p) => (filter === 'none' ? !p.client_id : p.client_id === filter));
  const ids = new Set(kept.map((p) => p.id));
  return {
    projects: kept,
    tasks: tasks.filter((t) => (t.project_id ? ids.has(t.project_id) : filter === 'none')),
  };
}
