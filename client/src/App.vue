<script setup>
import {
  Building2, CalendarDays, ChevronDown, ChevronRight, CalendarRange, CircleCheck, Inbox, LayoutDashboard, LayoutGrid, List, ListTodo, Menu, PartyPopper, Pencil, Plus,
  Settings, SquareKanban, Sun, Download, X, Paperclip, MailPlus,
} from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { api, setUnauthorizedHandler } from './api.js';
import { DEFAULT_REMINDER_HOUR, dayDiff, formatDue, isLate, todayKey } from './dates.js';
import { syncPush } from './push.js';
import { filterByClient, groupByClient } from './clients.js';
import { fileDrag, installFileDrop } from './attachments.js';
import AttachmentLibrary from './components/AttachmentLibrary.vue';
import EmailImport from './components/EmailImport.vue';
import { isEmailFile } from './email.js';
import ClientsPanel from './components/ClientsPanel.vue';
import Dashboard from './components/Dashboard.vue';
import KanbanBoard from './components/KanbanBoard.vue';
import LoginView from './components/LoginView.vue';
import ProjectEditor from './components/ProjectEditor.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import TaskEditor from './components/TaskEditor.vue';
import TaskView from './components/TaskView.vue';
import TaskInfo from './components/TaskInfo.vue';
import DragLayer from './components/DragLayer.vue';
import DayColumn from './components/DayColumn.vue';
import { drag, dropClass, onTaskDrop, onTaskDropDay, vTaskDrag } from './taskDrag.js';
import { byPriority, isUrgent, matchesFilter } from './priority.js';
import { IMPORTANCES, PRIORITIES } from './priorityUi.js';
import { ANDROID_APK_URL, isAndroidBrowser, isNative, nativeCall, nativeSync, sharedTaskDraft } from './native.js';

const user = ref(undefined); // undefined = loading, null = logged out
const projects = ref([]);
const clients = ref([]);
const showClients = ref(false);
const tasks = ref([]);
const view = ref('dashboard');
const quickTitle = ref('');
const editingTask = ref(null);
// An existing task opens in reading mode; « Modifier » switches the window to the editor.
const editMode = ref(false);
watch(editingTask, () => { editMode.value = false; }, { flush: 'sync' });
// Tasks are reloaded when the app comes back to the front: show the current version.
const viewedTask = computed(() => (editingTask.value?.id && !editMode.value
  ? tasks.value.find((t) => t.id === editingTask.value.id) ?? editingTask.value : null));
function editTask() {
  editingTask.value = viewedTask.value;
  editMode.value = true;
}
/** Leaves the editor for the reading mode, or closes the window (reading mode, new task). */
function leaveTask() {
  if (editMode.value) editMode.value = false;
  else editingTask.value = null;
}
const editingProject = ref(null);
const showSettings = ref(false);
const library = ref(null);
const libraryVersion = ref(0);
const menuOpen = ref(false);
const toast = ref(''); // message shown at the bottom
const toastAction = ref(null); // { label, run } for a button in the toast (Annuler)
let pendingTaskId = null;
let pendingDraft = null; // new task to open after loading: from the widget "+" or Android "Partager"
const appUpdate = ref(null); // Android app: newer release found on GitHub
const settingsSection = ref('');
// List sort (« due » or « priority ») and priority / importance filter, remembered on this device.
const LIST_KEY = 'taskman.listTools';
const listTools = ref({ sort: 'due', priority: '', importance: '', ...JSON.parse(localStorage.getItem(LIST_KEY) ?? '{}') });
watch(listTools, (v) => localStorage.setItem(LIST_KEY, JSON.stringify(v)), { deep: true });
const filtering = computed(() => Boolean(listTools.value.priority || listTools.value.importance));
const projectMode = ref(localStorage.getItem('taskman.projectMode') === 'list' ? 'list' : 'kanban');
watch(projectMode, (m) => localStorage.setItem('taskman.projectMode', m));
const dashboardMode = ref(['agenda', 'calendar'].includes(localStorage.getItem('taskman.dashboardMode')) ? localStorage.getItem('taskman.dashboardMode') : 'cards');
watch(dashboardMode, (m) => localStorage.setItem('taskman.dashboardMode', m));
const storedClientFilter = localStorage.getItem('taskman.clientFilter') ?? 'all';
const clientFilter = ref(/^\d+$/.test(storedClientFilter) ? Number(storedClientFilter) : storedClientFilter);
watch(clientFilter, (f) => localStorage.setItem('taskman.clientFilter', String(f)));
// Menu groups folded by the user, by client id ('none' = Sans client). Archived clients start folded.
const folded = ref(JSON.parse(localStorage.getItem('taskman.foldedClients') ?? '{}'));
watch(folded, (f) => localStorage.setItem('taskman.foldedClients', JSON.stringify(f)), { deep: true });

setUnauthorizedHandler(() => { user.value = null; });

let toastTimer = null;
function notify(msg, action = null) {
  toast.value = msg;
  toastAction.value = action;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.value = ''; toastAction.value = null; }, action ? 6000 : 3500);
}

function runToastAction() {
  const action = toastAction.value;
  toast.value = '';
  toastAction.value = null;
  action?.run();
}

async function guard(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e.status !== 401) notify(e.message);
  }
}

async function load() {
  const [p, t, c] = await Promise.all([api.projects(), api.tasks(), api.clients()]);
  loadEvents();
  projects.value = p;
  clients.value = c;
  tasks.value = t;
  openPendingTask();
}

/** Rendez-vous from external calendars (read-only); a failure keeps the previous ones. */
const calendarEvents = ref([]);
async function loadEvents() {
  calendarEvents.value = await api.calendarEvents().catch(() => calendarEvents.value);
}
setInterval(() => {
  if (user.value && document.visibilityState === 'visible') loadEvents();
}, 5 * 60_000);

function openPendingTask() {
  if (pendingDraft) {
    editingTask.value = { project_id: null, due_at: null, ...pendingDraft };
    pendingDraft = null;
    return;
  }
  if (!pendingTaskId) return;
  const task = tasks.value.find((t) => t.id === pendingTaskId);
  pendingTaskId = null;
  if (task) editingTask.value = task;
}

/** Handles links opened from a notification, the widget or Android "Partager": ?task=, ?new=1, ?share=, ?update=1. */
function takeTaskFromUrl(url) {
  const params = new URL(url, location.origin).searchParams;
  const id = Number(params.get('task'));
  if (id) pendingTaskId = id;
  if (params.get('new')) pendingDraft = {};
  if (params.has('share')) pendingDraft = sharedTaskDraft(params.get('share'), params.get('subject'));
  if (params.get('update')) {
    showSettings.value = true;
    settingsSection.value = 'app';
  }
  if ([...params.keys()].some((k) => ['task', 'new', 'share', 'subject', 'update'].includes(k))) history.replaceState(null, '', '/');
}

/** Android back button: closes the open panel; returns false when there is nothing to close. */
function goBack() {
  if (editingTask.value) leaveTask();
  else if (editingProject.value) editingProject.value = null;
  else if (showClients.value) showClients.value = false;
  else if (showSettings.value) showSettings.value = false;
  else if (menuOpen.value) menuOpen.value = false;
  else if (view.value !== 'dashboard') view.value = 'dashboard';
  else return false;
  return true;
}

// Android browser: suggest the Android app once a release exists, until dismissed.
const androidOffer = ref(null);
async function checkAndroidOffer() {
  if (!isAndroidBrowser() || localStorage.getItem('taskman.androidOfferDismissed')) return;
  androidOffer.value = await api.androidRelease().catch(() => null);
}
function dismissAndroidOffer() {
  localStorage.setItem('taskman.androidOfferDismissed', '1');
  androidOffer.value = null;
}

async function checkAppUpdate() {
  checkAndroidOffer();
  if (!isNative()) return;
  try {
    const status = await nativeCall('checkUpdate');
    appUpdate.value = status.available ? status.latest : null;
  } catch {
    // Offline or GitHub unreachable: try again next time.
  }
}

onMounted(async () => {
  window.taskmanBack = goBack;
  takeTaskFromUrl(location.href);
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'open-url') {
      takeTaskFromUrl(event.data.url);
      if (user.value) guard(load);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.querySelector('.move-sheet, .preview-backdrop, .picker-backdrop, .email-backdrop')) return; // they close themselves first
    if (editingTask.value) leaveTask();
    else if (editingProject.value) editingProject.value = null;
    else if (showClients.value) showClients.value = false;
    else if (showSettings.value) showSettings.value = false;
    else menuOpen.value = false;
  });
  installFileDrop({
    onTask: (taskId, files) => {
      const others = takeEmails(files, 'attach', tasks.value.find((t) => t.id === taskId));
      if (others.length) attachToTask(taskId, others);
    },
    onElsewhere: () => (files) => {
      const others = takeEmails(files, 'create');
      if (!others.length) return;
      if (view.value === 'attachments') library.value?.upload(others);
      else notify('Lâchez le fichier sur une tâche pour le joindre.');
    },
    onZone: (zone, files) => {
      const others = takeEmails(files, zone === 'email-attach' ? 'attach' : 'create');
      if (others.length) notify('Seuls les emails (.msg, .eml) vont ici : lâchez les autres fichiers sur une tâche.');
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user.value) guard(load);
  });
  try {
    user.value = (await api.me()).user;
    await load();
    syncPush();
    nativeSync();
    checkAppUpdate();
  } catch {
    user.value = null;
  }
});

async function onLoggedIn(u) {
  user.value = u;
  await guard(load);
  syncPush();
  nativeSync();
  checkAppUpdate();
}

function openAppUpdate() {
  settingsSection.value = 'app';
  showSettings.value = true;
}

async function logout() {
  await guard(() => api.logout());
  showSettings.value = false;
  user.value = null;
  tasks.value = [];
  projects.value = [];
  clients.value = [];
}

const clientById = computed(() => Object.fromEntries(clients.value.map((c) => [c.id, c])));
const projectGroups = computed(() => groupByClient(projects.value, clients.value));
const groupKey = (g) => g.client?.id ?? 'none';
const isFolded = (g) => folded.value[groupKey(g)] ?? Boolean(g.client?.archived);
function toggleGroup(g) {
  folded.value = { ...folded.value, [groupKey(g)]: !isFolded(g) };
}
const groupOpenCount = (g) => g.projects.reduce((n, p) => n + (p.open_count ?? 0), 0);

const projectById = computed(() => Object.fromEntries(projects.value.map((p) => [p.id, p])));
const open = computed(() => tasks.value.filter((t) => !t.done));
const overdue = (t) => isLate(t.due_at);

const views = computed(() => [
  { key: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, count: null },
  { key: 'today', label: 'Aujourd’hui', icon: Sun, count: open.value.filter((t) => t.due_at && dayDiff(t.due_at) <= 0).length },
  { key: 'upcoming', label: 'À venir', icon: CalendarDays, count: open.value.filter((t) => t.due_at && dayDiff(t.due_at) > 0).length },
  { key: 'inbox', label: 'Sans projet', icon: Inbox, count: open.value.filter((t) => !t.project_id).length },
  { key: 'all', label: 'Toutes', icon: ListTodo, count: open.value.length },
  { key: 'done', label: 'Terminées', icon: CircleCheck, count: null },
  { key: 'attachments', label: 'Pièces jointes', icon: Paperclip, count: null },
]);

const title = computed(() => {
  if (typeof view.value === 'number') return projectById.value[view.value]?.name ?? '';
  return views.value.find((v) => v.key === view.value)?.label ?? '';
});

const visible = computed(() => {
  const rows = viewTasks.value.filter((t) => matchesFilter(t, listTools.value));
  return listTools.value.sort === 'priority' && view.value !== 'done' && !showKanban.value ? [...rows].sort(byPriority) : rows;
});
const viewTasks = computed(() => {
  const v = view.value;
  if (typeof v === 'number') return tasks.value.filter((t) => t.project_id === v);
  switch (v) {
    case 'today': return open.value.filter((t) => t.due_at && dayDiff(t.due_at) <= 0);
    case 'upcoming': return open.value.filter((t) => t.due_at && dayDiff(t.due_at) > 0);
    case 'inbox': return open.value.filter((t) => !t.project_id);
    case 'done': return tasks.value.filter((t) => t.done).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''));
    default: return open.value;
  }
});

const currentProject = computed(() => (typeof view.value === 'number' ? projectById.value[view.value] : null));
const showKanban = computed(() => Boolean(currentProject.value?.stages?.length) && projectMode.value === 'kanban');

async function moveTask({ taskId, stageId, position }) {
  const task = tasks.value.find((t) => t.id === taskId);
  if (!task) return;
  const before = { ...task };
  const stage = currentProject.value?.stages.find((s) => s.id === stageId);
  Object.assign(task, { stage_id: stageId, position, done: stage?.kind === 'done' });
  await guard(async () => {
    try {
      Object.assign(task, await api.updateTask(taskId, { stage_id: stageId, position }));
    } catch (e) {
      Object.assign(task, before);
      throw e;
    }
    refreshProjects();
  });
}

/** What PATCH /tasks/:id needs to put a task back where it was (project, stage, position). */
function placement(task) {
  return task.project_id === null
    ? { project_id: null }
    : { project_id: task.project_id, stage_id: task.stage_id, position: task.position };
}

function projectName(id) {
  return id === null ? 'Sans projet' : projectById.value[id]?.name ?? 'projet';
}

/** Moves a task to another project (drag and drop, « Déplacer vers… »), with Annuler in the toast. */
async function moveToProject(task, projectId) {
  if (!task?.id || task.project_id === projectId) return;
  const back = placement(task);
  await guard(async () => {
    const updated = await api.updateTask(task.id, { project_id: projectId });
    Object.assign(tasks.value.find((t) => t.id === task.id) ?? task, updated);
    refreshProjects();
    announceMove(task.id, projectId, back);
  });
}

function announceMove(taskId, projectId, back) {
  const stage = projectId === null ? '' : ` (${tasks.value.find((t) => t.id === taskId)?.done ? 'Terminé' : 'Todo'})`;
  notify(`Déplacée vers ${projectName(projectId)}${stage}`, {
    label: 'Annuler',
    run: () => guard(async () => {
      const restored = await api.updateTask(taskId, back);
      const local = tasks.value.find((t) => t.id === taskId);
      if (local) Object.assign(local, restored);
      refreshProjects();
    }),
  });
}

onTaskDrop(moveToProject);

/** Calendar column: a task dropped on a day gets that day as due date (its reminder hour is kept). */
async function moveToDay(task, key) {
  const local = tasks.value.find((t) => t.id === task?.id);
  if (!local) return;
  const dueAt = key;
  if (dueAt === local.due_at) return;
  const back = { due_at: local.due_at, reminder_hour: local.reminder_hour };
  const patch = { due_at: dueAt };
  // A task without a due date had no reminder: it gets the default one, like a new task.
  if (!local.due_at && local.reminder_hour == null) patch.reminder_hour = DEFAULT_REMINDER_HOUR;
  await guard(async () => {
    Object.assign(local, await api.updateTask(local.id, patch));
    notify(`Échéance : ${formatDue(dueAt)}`, {
      label: 'Annuler',
      run: () => guard(async () => {
        Object.assign(local, await api.updateTask(local.id, back));
      }),
    });
  });
}

onTaskDropDay(moveToDay);
const dayColumnTasks = computed(() => filterByClient(projects.value, tasks.value, clientFilter.value).tasks);

async function stagesChanged(stages) {
  const project = projectById.value[editingProject.value?.id];
  if (project) project.stages = stages;
  // Deleting a stage moves its tasks: reload them.
  tasks.value = await api.tasks().catch(() => tasks.value);
}

const overdueCount = computed(() => open.value.filter(overdue).length);

function select(v) {
  view.value = v;
  menuOpen.value = false;
}

/** Due day for tasks added from "Aujourd'hui". */
const todayDue = () => todayKey();

async function quickAdd() {
  const title = quickTitle.value.trim();
  if (!title) return;
  const body = { title };
  if (typeof view.value === 'number') body.project_id = view.value;
  if (view.value === 'today') body.due_at = todayDue();
  await guard(async () => {
    const task = await api.createTask(body);
    tasks.value.push(task);
    quickTitle.value = '';
  });
}

async function toggle(task) {
  await guard(async () => {
    const updated = await api.updateTask(task.id, { done: !task.done });
    Object.assign(task, updated);
    refreshProjects();
  });
}

function newTask() {
  editingTask.value = {
    project_id: typeof view.value === 'number' ? view.value : null,
    due_at: view.value === 'today' ? todayDue() : null,
  };
}

async function saveTask(data) {
  const current = editingTask.value;
  await guard(async () => {
    if (current.id) {
      const back = placement(current);
      const updated = await api.updateTask(current.id, data);
      Object.assign(tasks.value.find((t) => t.id === current.id), updated);
      if (back.project_id !== updated.project_id) announceMove(current.id, updated.project_id, back);
    } else {
      const { attachments, ...body } = data;
      const created = await api.createTask(body);
      tasks.value.push(created);
      if (attachments?.files.length || attachments?.linkIds.length) await sendPending(created, attachments);
    }
    editingTask.value = null;
    refreshProjects();
  });
}

/** New task saved with files waiting: upload them and link the library picks. */
async function sendPending(task, { files, linkIds }) {
  const local = tasks.value.find((t) => t.id === task.id) ?? task;
  for (const id of linkIds) await api.linkAttachment(id, task.id).catch((e) => notify(e.message));
  for (const f of files) await api.uploadAttachment(f, task.id).catch((e) => notify(`${f.name} : ${e.message}`));
  local.attachment_count = (await api.attachments({ task_id: task.id }).catch(() => [])).length;
  libraryVersion.value++;
}

/**
 * Emails among dropped files open the email dialog, one after the other. Returns the other files.
 * mode: 'create' (new task from the email) or 'attach' (to `task`, or to a task picked in the dialog).
 */
const emailQueue = ref([]);
let emailSeq = 0;
function takeEmails(files, mode, task = null) {
  const emails = files.filter(isEmailFile);
  emailQueue.value.push(...emails.map((file) => ({ id: ++emailSeq, file, mode, task })));
  return files.filter((f) => !isEmailFile(f));
}
function emailDone(kind, { task, count, images, skipped }) {
  emailQueue.value.shift();
  if (kind === 'created') tasks.value.push(task);
  const local = tasks.value.find((t) => t.id === task.id);
  if (local && (count || images)) {
    api.attachments({ task_id: task.id }).then((list) => { local.attachment_count = list.length; }).catch(() => {});
  }
  if (count || images) libraryVersion.value++;
  refreshProjects();
  const what = kind === 'created' ? `Tâche « ${task.title} » créée` : `Email joint à « ${task.title} »`;
  const files = kind === 'created' && count ? ` avec ${count > 1 ? `${count} pièces jointes` : '1 pièce jointe'}` : '';
  notify(skipped.length ? `${what}${files}. Ignoré : ${skipped.map((s) => s.name).join(', ')} (${skipped[0].error})` : `${what}${files}.`,
    { label: 'Ouvrir', run: () => { editingTask.value = tasks.value.find((t) => t.id === task.id) ?? task; } });
}

/** Files dropped from the computer on a task row or card. */
async function attachToTask(taskId, files) {
  const task = tasks.value.find((t) => t.id === taskId);
  if (!task || !files.length) return;
  notify(`Envoi de ${files.length > 1 ? `${files.length} fichiers` : files[0].name}…`);
  let ok = 0;
  for (const f of files) {
    try {
      await api.uploadAttachment(f, taskId);
      ok++;
    } catch (e) {
      notify(`${f.name} : ${e.message}`);
      return;
    }
  }
  task.attachment_count = (task.attachment_count ?? 0) + ok;
  libraryVersion.value++;
  notify(`${ok > 1 ? `${ok} fichiers joints` : 'Fichier joint'} à « ${task.title} »`);
}

function openFromLibrary(task) {
  if (task) editingTask.value = task;
}

async function reloadTasks() {
  tasks.value = await api.tasks().catch(() => tasks.value);
}

async function deleteTask() {
  const current = editingTask.value;
  if (!confirm(`Supprimer « ${current.title} » ?`)) return;
  await guard(async () => {
    await api.deleteTask(current.id);
    tasks.value = tasks.value.filter((t) => t.id !== current.id);
    editingTask.value = null;
    refreshProjects();
  });
}

async function refreshProjects() {
  projects.value = await api.projects().catch(() => projects.value);
}

async function refreshClients() {
  clients.value = await api.clients().catch(() => clients.value);
  // A deleted client leaves its projects without client.
  await refreshProjects();
  if (typeof clientFilter.value === 'number' && !clientById.value[clientFilter.value]) clientFilter.value = 'all';
}

function clientCreated(client) {
  clients.value = [...clients.value, client];
}

async function saveProject(data) {
  const current = editingProject.value;
  await guard(async () => {
    if (current.id) await api.updateProject(current.id, data);
    else view.value = (await api.createProject(data)).id;
    editingProject.value = null;
    await refreshProjects();
    refreshClients();
  });
}

async function deleteProject() {
  const current = editingProject.value;
  if (!confirm(`Supprimer le projet « ${current.name} » et toutes ses tâches ?`)) return;
  await guard(async () => {
    await api.deleteProject(current.id);
    tasks.value = tasks.value.filter((t) => t.project_id !== current.id);
    editingProject.value = null;
    view.value = 'dashboard';
    await refreshProjects();
  });
}
</script>

<template>
  <div v-if="user === undefined" class="splash">Chargement…</div>
  <LoginView v-else-if="user === null" @logged-in="onLoggedIn" />
  <div v-else class="layout" :class="{ 'menu-open': menuOpen, 'task-dragging': drag.task }">
    <aside class="sidebar">
      <div class="brand">
        <img src="/icon.svg" alt="" width="28" height="28" />
        <span>Taskman</span>
      </div>
      <nav>
        <button
          v-for="v in views" :key="v.key" class="nav-item" :class="{ active: view === v.key }"
          @click="select(v.key)"
        >
          <span class="nav-label"><component :is="v.icon" :size="18" aria-hidden="true" />{{ v.label }}</span>
          <span v-if="v.key === 'today' && overdueCount" class="badge danger" :title="`${overdueCount} en retard`">{{ v.count }}</span>
          <span v-else-if="v.count" class="badge">{{ v.count }}</span>
        </button>
        <div class="nav-title">
          <span>Projets</span>
          <span class="nav-actions">
            <button class="icon" title="Gérer les clients" aria-label="Gérer les clients" @click="showClients = true; menuOpen = false"><Building2 :size="17" /></button>
            <button class="icon" title="Nouveau projet" aria-label="Nouveau projet" @click="editingProject = {}"><Plus :size="18" /></button>
          </span>
        </div>
        <template v-if="clients.length">
          <template v-for="g in projectGroups" :key="groupKey(g)">
            <button class="nav-group" :aria-expanded="!isFolded(g)" @click="toggleGroup(g)">
              <component :is="isFolded(g) ? ChevronRight : ChevronDown" :size="14" aria-hidden="true" />
              <i v-if="g.client" class="dot" :style="{ background: g.client.color }"></i>
              <span>{{ g.client?.name ?? 'Sans client' }}</span>
              <span v-if="isFolded(g) && groupOpenCount(g)" class="spacer"></span>
              <span v-if="isFolded(g) && groupOpenCount(g)" class="badge">{{ groupOpenCount(g) }}</span>
            </button>
            <template v-if="!isFolded(g)">
              <button
                v-for="p in g.projects" :key="p.id" class="nav-item indent" :class="[{ active: view === p.id }, dropClass(p.id)]"
                :data-drop-project="p.id"
                @click="select(p.id)"
              >
                <span class="nav-label"><i class="dot" :style="{ background: p.color }"></i>{{ p.name }}</span>
                <span v-if="p.open_count" class="badge">{{ p.open_count }}</span>
              </button>
            </template>
          </template>
        </template>
        <template v-else>
          <button
            v-for="p in projects" :key="p.id" class="nav-item" :class="[{ active: view === p.id }, dropClass(p.id)]"
            :data-drop-project="p.id"
            @click="select(p.id)"
          >
            <span class="nav-label"><i class="dot" :style="{ background: p.color }"></i>{{ p.name }}</span>
            <span v-if="p.open_count" class="badge">{{ p.open_count }}</span>
          </button>
        </template>
      </nav>
      <button class="nav-item settings" @click="showSettings = true; menuOpen = false">
        <span class="nav-label"><Settings :size="18" aria-hidden="true" />Réglages</span>
      </button>
    </aside>
    <div class="scrim" @click="menuOpen = false"></div>

    <main class="content" :class="{ wide: showKanban || view === 'attachments', dash: view === 'dashboard', 'cal-full': view === 'dashboard' && dashboardMode === 'calendar', 'files-dragging': fileDrag.active }">
      <header class="topbar">
        <button class="icon menu" aria-label="Menu" @click="menuOpen = !menuOpen"><Menu :size="22" /></button>
        <h1>{{ title }}<span v-if="currentProject?.client_id && clientById[currentProject.client_id]" class="h1-client"> · {{ clientById[currentProject.client_id].name }}</span></h1>
        <button
          v-if="typeof view === 'number'" class="icon" title="Modifier le projet" aria-label="Modifier le projet"
          @click="editingProject = projectById[view]"
        ><Pencil :size="18" /></button>
        <span class="spacer"></span>
        <div v-if="view === 'dashboard'" class="segmented" role="group" aria-label="Vue du tableau de bord">
          <button :aria-pressed="dashboardMode === 'cards'" title="Synthèse" @click="dashboardMode = 'cards'">
            <LayoutGrid :size="18" aria-hidden="true" /><span class="hide-mobile">Synthèse</span>
          </button>
          <button :aria-pressed="dashboardMode === 'agenda'" title="Agenda" @click="dashboardMode = 'agenda'">
            <CalendarRange :size="18" aria-hidden="true" /><span class="hide-mobile">Agenda</span>
          </button>
          <button :aria-pressed="dashboardMode === 'calendar'" title="Calendrier" @click="dashboardMode = 'calendar'">
            <CalendarDays :size="18" aria-hidden="true" /><span class="hide-mobile">Calendrier</span>
          </button>
        </div>
        <div v-if="currentProject" class="segmented" role="group" aria-label="Affichage">
          <button :aria-pressed="projectMode === 'list'" title="Liste" aria-label="Liste" @click="projectMode = 'list'"><List :size="18" /></button>
          <button :aria-pressed="projectMode === 'kanban'" title="Kanban" aria-label="Kanban" @click="projectMode = 'kanban'"><SquareKanban :size="18" /></button>
        </div>
        <button class="primary with-icon" aria-label="Nouvelle tâche" @click="newTask"><Plus :size="18" aria-hidden="true" /><span class="hide-mobile">Tâche</span></button>
      </header>

      <button v-if="appUpdate" class="update-banner" @click="openAppUpdate">
        <Download :size="18" aria-hidden="true" />
        <span>Taskman {{ appUpdate.version }} est disponible</span>
        <strong>Mettre à jour</strong>
      </button>

      <div v-if="androidOffer" class="update-banner">
        <Download :size="18" aria-hidden="true" />
        <span>L’application Android est disponible (rappels fiables, widget).</span>
        <a :href="ANDROID_APK_URL"><strong>Installer</strong></a>
        <button class="icon" aria-label="Masquer" title="Masquer" @click="dismissAndroidOffer"><X :size="16" /></button>
      </div>

      <form v-if="!['done', 'dashboard', 'attachments'].includes(view)" class="quick-add" @submit.prevent="quickAdd">
        <input v-model="quickTitle" placeholder="Ajouter une tâche… (Entrée)" maxlength="500" />
      </form>

      <div v-if="!['dashboard', 'attachments'].includes(view)" class="list-tools">
        <div v-if="view !== 'done' && !showKanban" class="segmented" role="group" aria-label="Trier par">
          <button type="button" :aria-pressed="listTools.sort === 'due'" @click="listTools.sort = 'due'">Échéance</button>
          <button type="button" :aria-pressed="listTools.sort === 'priority'" @click="listTools.sort = 'priority'">Priorité</button>
        </div>
        <select v-model="listTools.priority" :class="{ active: listTools.priority }" aria-label="Filtrer par priorité">
          <option value="">Toutes priorités</option>
          <option v-for="p in PRIORITIES" :key="p.key" :value="p.key">{{ p.label }}</option>
        </select>
        <select v-model="listTools.importance" :class="{ active: listTools.importance }" aria-label="Filtrer par importance">
          <option value="">Toutes importances</option>
          <option v-for="i in IMPORTANCES" :key="i.key" :value="i.key">{{ i.key === 'none' ? 'Sans importance' : i.label }}</option>
        </select>
        <button v-if="filtering" type="button" class="link" @click="listTools.priority = ''; listTools.importance = ''">Effacer les filtres</button>
      </div>

      <Dashboard
        v-if="view === 'dashboard'" v-model:client-filter="clientFilter" :mode="dashboardMode" :user="user" :projects="projects" :tasks="tasks"
        :clients="clients" :client-by-id="clientById" :project-by-id="projectById" :events="calendarEvents" @open="editingTask = $event" @toggle="toggle" @select="select" @new-project="editingProject = {}"
        @new-task="editingTask = { project_id: null, due_at: $event }"
      />
      <AttachmentLibrary
        v-else-if="view === 'attachments'" ref="library" :tasks="tasks" :projects="projects" :clients="clients" :version="libraryVersion"
        @open-task="openFromLibrary" @changed="reloadTasks" @error="notify" @notice="notify"
      />
      <KanbanBoard
        v-else-if="showKanban" :stages="currentProject.stages" :tasks="visible"
        @move="moveTask" @open="editingTask = $event"
      />
      <ul v-else class="tasks">
        <li
          v-for="t in visible" :key="t.id" v-task-drag="t" class="task" :class="{ done: t.done, urgent: isUrgent(t), 'file-hot': fileDrag.over === t.id }"
          :data-file-task="t.id"
        >
          <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="toggle(t)" />
          <TaskInfo :task="t" :project-by-id="projectById" :client-by-id="clientById" :show-project="typeof view !== 'number'" show-notes @open="editingTask = t" />
        </li>
        <li v-if="!visible.length" class="empty"><PartyPopper :size="36" aria-hidden="true" /><span>{{ filtering && viewTasks.length ? 'Aucune tâche pour ces filtres' : 'Rien ici' }}</span></li>
      </ul>
    </main>

    <TaskView
      v-if="viewedTask" :key="`view-${viewedTask.id}`" :task="viewedTask" :project-by-id="projectById" :client-by-id="clientById"
      @edit="editTask" @toggle="toggle(viewedTask)" @close="editingTask = null" @error="notify"
    />
    <TaskEditor
      v-else-if="editingTask" :key="editingTask.id ?? 'new'" :task="editingTask" :projects="projects"
      :default-reminder="DEFAULT_REMINDER_HOUR" @save="saveTask" @delete="deleteTask" @cancel="leaveTask" @close="editingTask = null"
      @attachments="editingTask.attachment_count = $event; libraryVersion++" @error="notify"
      :clients="clients"
    />
    <DayColumn v-if="view === 'dashboard' && dashboardMode !== 'calendar'" :tasks="dayColumnTasks" :project-by-id="projectById" :events="calendarEvents" @open="editingTask = $event" />
    <DragLayer :projects="projects" :project-by-id="projectById" />
    <div v-if="fileDrag.active && !editingTask && !emailQueue.length" class="email-zones" aria-hidden="true">
      <div class="email-zone" :class="{ hot: fileDrag.zone === 'email-create' }" data-drop-zone="email-create">
        <MailPlus :size="22" /><span><b>Créer une tâche</b><small>depuis un email Outlook{{ currentProject ? ` · ${currentProject.name}` : '' }}</small></span>
      </div>
      <div class="email-zone" :class="{ hot: fileDrag.zone === 'email-attach' }" data-drop-zone="email-attach">
        <Paperclip :size="22" /><span><b>Joindre à une tâche</b><small>ou lâchez l’email sur une tâche</small></span>
      </div>
    </div>
    <EmailImport
      v-if="emailQueue.length" :key="emailQueue[0].id" :file="emailQueue[0].file" :mode="emailQueue[0].mode"
      :task="emailQueue[0].task" :tasks="tasks" :projects="projects" :clients="clients" :project-id="currentProject?.id ?? null"
      @created="emailDone('created', $event)" @attached="emailDone('attached', $event)" @close="emailQueue.shift()"
    />
    <ProjectEditor
      v-if="editingProject" :project="editingProject" :clients="clients"
      @client-created="clientCreated" @save="saveProject" @delete="deleteProject" @close="editingProject = null"
      @stages="stagesChanged" @error="notify"
    />
    <SettingsPanel
      v-if="showSettings" :user="user" :section="settingsSection" @updated="appUpdate = $event"
      @close="showSettings = false; settingsSection = ''" @calendars="loadEvents" @logout="logout" @clients="showSettings = false; showClients = true" />
    <ClientsPanel v-if="showClients" :clients="clients" @close="showClients = false" @change="refreshClients" @error="notify" />
    <div v-if="toast" class="toast" :class="{ 'with-action': toastAction }" role="status">
      <span>{{ toast }}</span>
      <button v-if="toastAction" type="button" class="toast-action" @click="runToastAction">{{ toastAction.label }}</button>
    </div>
  </div>
</template>
