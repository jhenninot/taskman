import { api, getConfig, isWebUrl, quoteToHtml } from './lib/api.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { el.hidden = !on; };
const PENDING_MAX_AGE = 2 * 60_000;

let cfg;
let page = { url: '', title: '', selection: '' };
let projects = [];
let clients = new Map();
let selected = null; // task chosen in the "Tâche existante" tab

if (new URLSearchParams(location.search).has('window')) document.body.classList.add('window');

const openSettings = () => { chrome.runtime.openOptionsPage(); window.close(); };
$('settings').addEventListener('click', openSettings);
$('go-setup').addEventListener('click', openSettings);
$('fatal-settings').addEventListener('click', openSettings);
$('done-close').addEventListener('click', () => window.close());
$('open-app').addEventListener('click', () => { chrome.tabs.create({ url: `${cfg.server}/` }); window.close(); });

function fatal(message) {
  show($('main'), false);
  $('fatal-text').textContent = message;
  show($('fatal'));
}

/** Page to add: what the context menu handed over, otherwise the active tab and its selection. */
async function readPage() {
  const { pending } = await chrome.storage.session.get('pending');
  if (pending) {
    await chrome.storage.session.remove('pending');
    if (Date.now() - pending.at < PENDING_MAX_AGE) return pending;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = { url: tab?.url ?? '', title: tab?.title ?? '', selection: '', favicon: tab?.favIconUrl };
  if (tab?.id && isWebUrl(result.url)) {
    try {
      const [{ result: sel }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => String(window.getSelection?.() ?? '').slice(0, 20_000),
      });
      result.selection = sel ?? '';
    } catch {
      // Pages where scripts are not allowed (Chrome Web Store, PDF viewer...): no selection.
    }
  }
  return result;
}

function renderPage() {
  $('page-title').textContent = page.title || page.url || 'Page sans titre';
  $('page-url').textContent = isWebUrl(page.url) ? page.url.replace(/^https?:\/\/(www\.)?/, '') : 'Cette page n\'a pas d\'adresse web : aucun lien ne sera ajouté.';
  if (page.favicon && /^https?:|^data:image\//.test(page.favicon)) $('page-icon').src = page.favicon;
  $('title').value = page.title || '';
  $('notes').value = page.selection ? page.selection.trim() : '';
  $('tab-attach').disabled = !isWebUrl(page.url);
}

// ---------- Onglets ----------
function setTab(name) {
  const attach = name === 'attach';
  $('tab-new').classList.toggle('on', !attach);
  $('tab-attach').classList.toggle('on', attach);
  show($('form-new'), !attach);
  show($('form-attach'), attach);
  if (attach) {
    $('search').focus();
    if (!$('results').childElementCount) search();
  } else $('title').focus();
}
$('tab-new').addEventListener('click', () => setTab('new'));
$('tab-attach').addEventListener('click', () => setTab('attach'));

// ---------- Nouvelle tâche ----------
function fillProjects(preferred) {
  const sel = $('project');
  sel.replaceChildren(new Option('Sans projet', ''));
  const groups = new Map();
  for (const p of projects) {
    const client = p.client_id ? clients.get(p.client_id) : null;
    const key = client && !client.archived ? client.name : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'fr')));
  for (const key of keys) {
    const parent = key ? sel.appendChild(Object.assign(document.createElement('optgroup'), { label: key })) : sel;
    for (const p of groups.get(key)) parent.appendChild(new Option(p.name, String(p.id)));
  }
  if (preferred && projects.some((p) => String(p.id) === String(preferred))) sel.value = String(preferred);
  fillStages();
}

function fillStages() {
  const project = projects.find((p) => String(p.id) === $('project').value);
  const sel = $('stage');
  sel.replaceChildren(...(project?.stages ?? []).map((s) => new Option(s.name, String(s.id))));
  const todo = project?.stages.find((s) => s.kind === 'todo');
  if (todo) sel.value = String(todo.id);
  sel.disabled = !project;
  if (!project) sel.replaceChildren(new Option('—', ''));
}
$('project').addEventListener('change', fillStages);

function syncReminder() {
  $('reminder').disabled = !$('due').value;
}
$('due').addEventListener('input', syncReminder);

$('form-new').addEventListener('submit', async (e) => {
  e.preventDefault();
  show($('new-error'), false);
  $('create').disabled = true;
  try {
    const body = {
      title: $('title').value.trim(),
      notes: quoteToHtml($('notes').value),
      link: isWebUrl(page.url) ? page.url : '',
      project_id: $('project').value ? Number($('project').value) : null,
      priority: $('priority').value,
      importance: $('importance').value,
    };
    if (body.project_id && $('stage').value) body.stage_id = Number($('stage').value);
    if ($('due').value) {
      body.due_at = new Date($('due').value).toISOString();
      const r = $('reminder').value;
      if (r === 'none') body.reminder_minutes = null;
      else if (r !== '') body.reminder_minutes = Number(r);
    }
    const task = await api(cfg, 'POST', '/tasks', body);
    await chrome.storage.local.set({ lastProject: $('project').value });
    finish(task.id, `Tâche « ${task.title} » créée.`);
  } catch (err) {
    $('new-error').textContent = err.message;
    show($('new-error'));
  } finally {
    $('create').disabled = false;
  }
});

// ---------- Tâche existante ----------
let searchTimer;
let searchSeq = 0;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, 250);
});

async function search() {
  const seq = ++searchSeq;
  const q = $('search').value.trim();
  try {
    const tasks = await api(cfg, 'GET', `/tasks?done=0&limit=30${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    if (seq !== searchSeq) return;
    renderResults(tasks);
  } catch (err) {
    $('attach-error').textContent = err.message;
    show($('attach-error'));
  }
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'numeric' });

function renderResults(tasks) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const box = $('results');
  box.replaceChildren();
  show($('empty'), tasks.length === 0);
  for (const t of tasks) {
    const project = byId.get(t.project_id);
    const stage = project?.stages.find((s) => s.id === t.stage_id);
    const item = document.createElement('div');
    item.className = 'item';
    item.tabIndex = 0;
    const dot = document.createElement('span');
    dot.className = 'dot';
    if (project?.color) dot.style.background = project.color;
    const text = document.createElement('div');
    const title = document.createElement('div');
    title.className = 't';
    title.textContent = `${{ urgent: '⇈ ', high: '⌃ ', low: '⌄ ' }[t.priority] ?? ''}${t.title}`;
    const meta = document.createElement('div');
    meta.className = 'm';
    meta.textContent = [
      project ? `${project.name}${stage ? ` › ${stage.name}` : ''}` : 'Sans projet',
      { minor: 'mineure', major: 'majeure', blocking: 'bloquante' }[t.importance] ?? null,
      t.due_at ? `échéance ${dateFmt.format(new Date(t.due_at))}` : null,
      t.link ? 'a déjà un lien' : 'pas de lien',
    ].filter(Boolean).join(' · ');
    text.append(title, meta);
    item.append(dot, text);
    const choose = () => select(t, item);
    item.addEventListener('click', choose);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    item.addEventListener('dblclick', () => $('form-attach').requestSubmit());
    box.append(item);
    if (selected?.id === t.id) item.classList.add('on');
  }
}

function select(task, item) {
  selected = task;
  for (const el of $('results').children) el.classList.toggle('on', el === item);
  $('attach-info').textContent = !task.link
    ? 'La page remplira le champ Lien de cette tâche.'
    : task.link === page.url
      ? 'Cette page est déjà le lien de cette tâche.'
      : 'Cette tâche a déjà un lien : la page sera ajoutée en bas de ses notes, sous « Liens ».';
  show($('attach-info'));
  $('attach').disabled = false;
}

$('form-attach').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selected) return;
  show($('attach-error'), false);
  $('attach').disabled = true;
  try {
    const { task, placed } = await api(cfg, 'POST', `/tasks/${selected.id}/links`, { url: page.url, title: page.title || page.url });
    const text = {
      link: `Lien ajouté à « ${task.title} ».`,
      notes: `Page ajoutée aux notes de « ${task.title} », sous « Liens ».`,
      already: `Cette page était déjà rattachée à « ${task.title} ».`,
    }[placed];
    finish(task.id, text);
  } catch (err) {
    $('attach-error').textContent = err.message;
    show($('attach-error'));
    $('attach').disabled = false;
  }
});

// ---------- Fin ----------
function finish(taskId, text) {
  show($('main'), false);
  $('done-text').textContent = text;
  $('done-open').onclick = () => {
    chrome.tabs.create({ url: `${cfg.server}/?task=${taskId}` });
    window.close();
  };
  show($('done'));
}

// ---------- Démarrage ----------
async function start() {
  cfg = await getConfig();
  if (!cfg.server || !cfg.token) return show($('setup'));
  show($('open-app'));
  page = await readPage();
  renderPage();
  show($('main'));
  syncReminder();
  try {
    const [p, c] = await Promise.all([api(cfg, 'GET', '/projects'), api(cfg, 'GET', '/clients')]);
    projects = p;
    clients = new Map(c.map((x) => [x.id, x]));
  } catch (err) {
    return fatal(err.message);
  }
  fillProjects(cfg.lastProject ?? cfg.defaultProject);
  setTab(page.mode === 'attach' && isWebUrl(page.url) ? 'attach' : 'new');
}

start().catch((err) => fatal(err.message));
