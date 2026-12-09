import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { fromLocal, htmlToMarkdown, localDay, markdownToHtml, toLocal } from './format.js';

export const INSTRUCTIONS = `Taskman : gestionnaire de tâches personnel (projets, étapes Kanban, clients, échéances avec rappel push).
- Les dates sont en heure de Paris, au format AAAA-MM-JJTHH:MM (une date seule = 09:00).
- Pour une vue d'ensemble, commencer par get_overview ; list_projects donne les ids des projets et de leurs étapes.
- Chaque projet a une étape « todo » en premier et « done » en dernier (fixes) ; une tâche dans l'étape done est terminée.
- Les notes des tâches s'écrivent et se lisent en Markdown.
- Chaque tâche a une priorité (low, medium par défaut, high, urgent = « Traitement immédiat ») et une importance (none par défaut, minor, major, blocking).
- Avant de supprimer quoi que ce soit, confirmer avec l'utilisateur.`;

const id = z.number().int().positive();
const nullableId = id.nullable();
const date = z.string().nullable().describe('AAAA-MM-JJTHH:MM, heure de Paris ; null pour retirer');
const reminder = z.number().int().min(0).max(43200).nullable()
  .describe('Minutes avant l\'échéance pour la notification (0 = à l\'échéance, null = aucun). Défaut : 60 si une échéance est donnée.');
const priority = z.enum(['low', 'medium', 'high', 'urgent'])
  .describe('Priorité : low = basse, medium = moyenne, high = haute, urgent = Traitement immédiat');
const importance = z.enum(['none', 'minor', 'major', 'blocking'])
  .describe('Importance : none = aucune, minor = mineure, major = majeure, blocking = bloquante');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe('Couleur #rrggbb');

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const ok = (data) => ({
  content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
});
const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true });

/** Drops undefined keys so PATCH only sends what Claude asked to change. */
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * Builds the MCP server. `api(method, path, body)` calls the Taskman REST API as the token's user
 * and throws an Error with the API message on failure.
 */
export function buildServer(api, { now = () => new Date() } = {}) {
  const server = new McpServer({ name: 'taskman', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  const tool = (name, config, handler) => server.registerTool(name, config, async (args) => {
    try {
      return ok(await handler(args ?? {}));
    } catch (e) {
      return fail(e.message);
    }
  });

  // --- Lookups used to describe tasks with names instead of bare ids ---
  async function context() {
    const [projects, clients] = await Promise.all([api('GET', '/projects'), api('GET', '/clients')]);
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const stageById = new Map(projects.flatMap((p) => p.stages.map((s) => [s.id, s])));
    return { projects, clients, projectById, clientById, stageById };
  }

  const describeTask = (t, ctx, { full = false } = {}) => {
    const project = t.project_id ? ctx.projectById.get(t.project_id) : null;
    const client = project?.client_id ? ctx.clientById.get(project.client_id) : null;
    return defined({
      id: t.id,
      title: t.title,
      done: t.done,
      due: toLocal(t.due_at),
      reminder_minutes: t.reminder_minutes,
      project: project ? { id: project.id, name: project.name } : null,
      client: client ? { id: client.id, name: client.name } : null,
      stage: t.stage_id ? { id: t.stage_id, name: ctx.stageById.get(t.stage_id)?.name } : null,
      priority: t.priority,
      importance: t.importance,
      link: t.link || undefined,
      notes: full ? htmlToMarkdown(t.notes) : undefined,
      has_notes: full ? undefined : Boolean(t.notes),
      done_at: full ? toLocal(t.done_at) : undefined,
      created_at: full ? toLocal(t.created_at) : undefined,
    });
  };

  const describeProject = (p, ctx) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    client: p.client_id ? { id: p.client_id, name: ctx.clientById.get(p.client_id)?.name } : null,
    open_tasks: p.open_count,
    stages: p.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, tasks: s.task_count })),
  });

  const taskBody = (a) => defined({
    title: a.title,
    notes: a.notes === undefined ? undefined : markdownToHtml(a.notes ?? ''),
    link: a.link === undefined ? undefined : (a.link ?? ''),
    project_id: a.project_id,
    stage_id: a.stage_id,
    due_at: fromLocal(a.due),
    reminder_minutes: a.reminder_minutes,
    priority: a.priority,
    importance: a.importance,
  });

  // ---------- Lecture ----------
  tool('get_overview', {
    title: 'Vue d\'ensemble',
    description: 'Tâches ouvertes en « Traitement immédiat » (immediate, quelle que soit l\'échéance), en retard, du jour et des 7 prochains jours, plus le nombre de tâches sans échéance. Point de départ pour « qu\'est-ce que j\'ai à faire ? ».',
    inputSchema: { client_id: id.optional().describe('Limiter aux projets de ce client') },
    annotations: READ,
  }, async ({ client_id }) => {
    const [ctx, tasks] = await Promise.all([context(), api('GET', '/tasks?done=0')]);
    const mine = client_id ? tasks.filter((t) => ctx.projectById.get(t.project_id)?.client_id === client_id) : tasks;
    const n = now();
    const today = localDay(n);
    const in7 = localDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 7));
    const groups = { overdue: [], today: [], next_7_days: [] };
    let noDue = 0;
    for (const t of mine) {
      if (!t.due_at) { noDue++; continue; }
      const day = localDay(new Date(t.due_at));
      // A task due earlier today stays in "today".
      if (day < today) groups.overdue.push(t);
      else if (day === today) groups.today.push(t);
      else if (day <= in7) groups.next_7_days.push(t);
    }
    return {
      now: toLocal(n.toISOString()),
      immediate: mine.filter((t) => t.priority === 'urgent').map((t) => describeTask(t, ctx)),
      overdue: groups.overdue.map((t) => describeTask(t, ctx)),
      today: groups.today.map((t) => describeTask(t, ctx)),
      next_7_days: groups.next_7_days.map((t) => describeTask(t, ctx)),
      open_without_due_date: noDue,
      open_total: mine.length,
    };
  });

  tool('list_tasks', {
    title: 'Lister les tâches',
    description: 'Liste les tâches avec filtres. Par défaut : tâches ouvertes, triées par échéance. Les notes ne sont pas incluses (voir get_task).',
    inputSchema: {
      status: z.enum(['open', 'done', 'all']).default('open'),
      project_id: z.union([id, z.literal('none')]).optional().describe('Id de projet, ou "none" pour les tâches hors projet'),
      client_id: id.optional(),
      stage_id: id.optional(),
      due_before: z.string().optional().describe('Échéance au plus tard (AAAA-MM-JJ ou AAAA-MM-JJTHH:MM, inclus)'),
      due_after: z.string().optional().describe('Échéance au plus tôt (AAAA-MM-JJ ou AAAA-MM-JJTHH:MM, inclus)'),
      search: z.string().optional().describe('Texte cherché dans le titre, les notes et le lien'),
      priority: z.array(priority).optional().describe('Garder ces priorités, par ex. ["urgent", "high"]'),
      importance: z.array(importance).optional().describe('Garder ces importances, par ex. ["blocking"]'),
      sort: z.enum(['due', 'priority']).default('due').describe('due : par échéance ; priority : Traitement immédiat d\'abord, puis échéance'),
      limit: z.number().int().min(1).max(500).default(100),
    },
    annotations: READ,
  }, async (a) => {
    const q = new URLSearchParams();
    if (a.status === 'open') q.set('done', '0');
    if (a.status === 'done') q.set('done', '1');
    if (a.project_id !== undefined) q.set('project_id', String(a.project_id));
    if (a.priority?.length) q.set('priority', a.priority.join(','));
    if (a.importance?.length) q.set('importance', a.importance.join(','));
    if (a.sort === 'priority') q.set('sort', 'priority');
    const [ctx, tasks] = await Promise.all([context(), api('GET', `/tasks?${q}`)]);
    const endOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fromLocal(`${v}T23:59`) : fromLocal(v));
    const startOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fromLocal(`${v}T00:00`) : fromLocal(v));
    const before = a.due_before ? endOf(a.due_before) : null;
    const after = a.due_after ? startOf(a.due_after) : null;
    const needle = a.search?.toLowerCase();
    const rows = tasks.filter((t) => (!a.client_id || ctx.projectById.get(t.project_id)?.client_id === a.client_id)
      && (!a.stage_id || t.stage_id === a.stage_id)
      && (!before || (t.due_at && t.due_at <= before))
      && (!after || (t.due_at && t.due_at >= after))
      && (!needle || `${t.title}\n${htmlToMarkdown(t.notes)}\n${t.link}`.toLowerCase().includes(needle)));
    return { count: rows.length, tasks: rows.slice(0, a.limit).map((t) => describeTask(t, ctx)) };
  });

  tool('get_task', {
    title: 'Détail d\'une tâche',
    description: 'Renvoie une tâche complète, notes en Markdown comprises.',
    inputSchema: { task_id: id },
    annotations: READ,
  }, async ({ task_id }) => {
    const [ctx, task] = await Promise.all([context(), api('GET', `/tasks/${task_id}`)]);
    return describeTask(task, ctx, { full: true });
  });

  tool('list_projects', {
    title: 'Lister les projets',
    description: 'Projets avec leur client, leur nombre de tâches ouvertes et leurs étapes Kanban (ids utiles pour stage_id).',
    inputSchema: { client_id: id.optional() },
    annotations: READ,
  }, async ({ client_id }) => {
    const ctx = await context();
    return ctx.projects.filter((p) => !client_id || p.client_id === client_id).map((p) => describeProject(p, ctx));
  });

  tool('list_clients', {
    title: 'Lister les clients',
    description: 'Clients avec coordonnées, notes, statut archivé et nombre de projets.',
    inputSchema: { include_archived: z.boolean().default(false) },
    annotations: READ,
  }, async ({ include_archived }) => {
    const clients = await api('GET', '/clients');
    return clients.filter((c) => include_archived || !c.archived);
  });

  // ---------- Tâches ----------
  tool('create_task', {
    title: 'Créer une tâche',
    description: 'Crée une tâche. Sans stage_id, une tâche de projet va dans l\'étape Todo.',
    inputSchema: {
      title: z.string().min(1).max(500),
      project_id: nullableId.optional(),
      stage_id: id.optional().describe('Étape du projet (voir list_projects)'),
      due: date.optional(),
      reminder_minutes: reminder.optional(),
      notes: z.string().max(50_000).optional().describe('Markdown'),
      link: z.string().max(2000).optional().describe('Adresse http(s), par ex. un ticket Jira'),
      priority: priority.optional().describe('Par défaut medium'),
      importance: importance.optional().describe('Par défaut none'),
    },
    annotations: WRITE,
  }, async (a) => {
    const [ctx, task] = await Promise.all([context(), api('POST', '/tasks', taskBody(a))]);
    return describeTask(task, ctx, { full: true });
  });

  tool('update_task', {
    title: 'Modifier une tâche',
    description: 'Modifie seulement les champs fournis : titre, notes (remplacées entièrement), lien, priorité, importance, échéance, rappel, projet, étape (déplacement Kanban), terminée ou non.',
    inputSchema: {
      task_id: id,
      title: z.string().min(1).max(500).optional(),
      project_id: nullableId.optional().describe('null pour sortir la tâche de son projet'),
      stage_id: id.optional(),
      due: date.optional(),
      reminder_minutes: reminder.optional(),
      notes: z.string().max(50_000).nullable().optional().describe('Markdown ; remplace les notes existantes'),
      link: z.string().max(2000).nullable().optional(),
      priority: priority.optional(),
      importance: importance.optional(),
      done: z.boolean().optional(),
    },
    annotations: WRITE,
  }, async (a) => {
    const body = { ...taskBody(a), ...defined({ done: a.done }) };
    if (!Object.keys(body).length) throw new Error('Aucun champ à modifier.');
    const [ctx, task] = await Promise.all([context(), api('PATCH', `/tasks/${a.task_id}`, body)]);
    return describeTask(task, ctx, { full: true });
  });

  tool('add_link_to_task', {
    title: 'Ajouter un lien à une tâche',
    description: 'Rattache une page web à une tâche : remplit le champ Lien s\'il est vide, sinon ajoute la page à la liste « Liens » en fin de notes.',
    inputSchema: {
      task_id: id,
      url: z.string().min(1).max(2000).describe('Adresse http(s)'),
      title: z.string().max(500).optional().describe('Texte du lien (titre de la page)'),
    },
    annotations: WRITE,
  }, async ({ task_id, url, title }) => {
    const [ctx, r] = await Promise.all([context(), api('POST', `/tasks/${task_id}/links`, defined({ url, title }))]);
    const where = { link: 'dans le champ Lien', notes: 'dans les notes (liste « Liens »)', already: 'déjà présent, rien changé' }[r.placed];
    return { placed: where, task: describeTask(r.task, ctx, { full: true }) };
  });

  tool('complete_task', {
    title: 'Terminer une tâche',
    description: 'Marque une tâche comme terminée (étape Terminé pour une tâche de projet), ou la rouvre avec done=false.',
    inputSchema: { task_id: id, done: z.boolean().default(true) },
    annotations: { ...WRITE, idempotentHint: true },
  }, async ({ task_id, done }) => {
    const [ctx, task] = await Promise.all([context(), api('PATCH', `/tasks/${task_id}`, { done })]);
    return describeTask(task, ctx);
  });

  tool('delete_task', {
    title: 'Supprimer une tâche',
    description: 'Supprime définitivement une tâche.',
    inputSchema: { task_id: id },
    annotations: DELETE,
  }, async ({ task_id }) => {
    await api('DELETE', `/tasks/${task_id}`);
    return `Tâche ${task_id} supprimée.`;
  });

  // ---------- Projets et étapes ----------
  tool('create_project', {
    title: 'Créer un projet',
    description: 'Crée un projet avec les étapes par défaut Todo, En cours, Terminé.',
    inputSchema: { name: z.string().min(1).max(200), color: color.optional(), client_id: nullableId.optional() },
    annotations: WRITE,
  }, async (a) => {
    const project = await api('POST', '/projects', defined(a));
    return describeProject({ ...project, open_count: 0 }, await context());
  });

  tool('update_project', {
    title: 'Modifier un projet',
    description: 'Renomme un projet, change sa couleur ou son client (null pour aucun client).',
    inputSchema: { project_id: id, name: z.string().min(1).max(200).optional(), color: color.optional(), client_id: nullableId.optional() },
    annotations: WRITE,
  }, async ({ project_id, ...rest }) => {
    await api('PATCH', `/projects/${project_id}`, defined(rest));
    const ctx = await context();
    return describeProject(ctx.projectById.get(project_id), ctx);
  });

  tool('delete_project', {
    title: 'Supprimer un projet',
    description: 'Supprime définitivement un projet ET toutes ses tâches.',
    inputSchema: { project_id: id },
    annotations: DELETE,
  }, async ({ project_id }) => {
    await api('DELETE', `/projects/${project_id}`);
    return `Projet ${project_id} et ses tâches supprimés.`;
  });

  const stagesOf = async (projectId) => (await api('GET', `/projects/${projectId}/stages`))
    .map((s) => ({ id: s.id, name: s.name, kind: s.kind, tasks: s.task_count }));

  tool('add_stage', {
    title: 'Ajouter une étape',
    description: 'Ajoute une étape intermédiaire au Kanban d\'un projet, juste avant Terminé.',
    inputSchema: { project_id: id, name: z.string().min(1).max(100) },
    annotations: WRITE,
  }, async ({ project_id, name }) => {
    await api('POST', `/projects/${project_id}/stages`, { name });
    return stagesOf(project_id);
  });

  tool('rename_stage', {
    title: 'Renommer une étape',
    description: 'Renomme une étape intermédiaire (Todo et Terminé sont fixes).',
    inputSchema: { project_id: id, stage_id: id, name: z.string().min(1).max(100) },
    annotations: WRITE,
  }, async ({ project_id, stage_id, name }) => {
    await api('PATCH', `/projects/${project_id}/stages/${stage_id}`, { name });
    return stagesOf(project_id);
  });

  tool('reorder_stages', {
    title: 'Réordonner les étapes',
    description: 'Change l\'ordre des étapes intermédiaires. stage_ids doit lister TOUTES les étapes intermédiaires du projet, dans l\'ordre voulu.',
    inputSchema: { project_id: id, stage_ids: z.array(id) },
    annotations: { ...WRITE, idempotentHint: true },
  }, async ({ project_id, stage_ids }) => {
    await api('PUT', `/projects/${project_id}/stages/order`, { ids: stage_ids });
    return stagesOf(project_id);
  });

  tool('delete_stage', {
    title: 'Supprimer une étape',
    description: 'Supprime une étape intermédiaire ; ses tâches passent dans l\'étape précédente.',
    inputSchema: { project_id: id, stage_id: id },
    annotations: DELETE,
  }, async ({ project_id, stage_id }) => {
    const { moved, stages } = await api('DELETE', `/projects/${project_id}/stages/${stage_id}`);
    return { moved_tasks: moved, stages: stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, tasks: s.task_count })) };
  });

  // ---------- Clients ----------
  const clientFields = {
    name: z.string().min(1).max(200),
    color: color.optional(),
    contact: z.string().max(200).optional().describe('Nom du contact'),
    email: z.string().max(200).optional(),
    phone: z.string().max(50).optional(),
    notes: z.string().max(10_000).optional().describe('Texte libre'),
  };

  tool('create_client', {
    title: 'Créer un client',
    description: 'Crée un client (auquel on peut ensuite rattacher des projets).',
    inputSchema: clientFields,
    annotations: WRITE,
  }, async (a) => api('POST', '/clients', defined(a)));

  tool('update_client', {
    title: 'Modifier un client',
    description: 'Modifie seulement les champs fournis ; archived=true pour archiver le client.',
    inputSchema: { client_id: id, ...clientFields, name: clientFields.name.optional(), archived: z.boolean().optional() },
    annotations: WRITE,
  }, async ({ client_id, ...rest }) => api('PATCH', `/clients/${client_id}`, defined(rest)));

  tool('delete_client', {
    title: 'Supprimer un client',
    description: 'Supprime un client ; ses projets sont conservés, sans client.',
    inputSchema: { client_id: id },
    annotations: DELETE,
  }, async ({ client_id }) => {
    await api('DELETE', `/clients/${client_id}`);
    return `Client ${client_id} supprimé (ses projets sont conservés).`;
  });

  return server;
}
