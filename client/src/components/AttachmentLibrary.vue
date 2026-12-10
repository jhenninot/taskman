<script setup>
import {
  Check, Copy, Download, ExternalLink, LayoutGrid, Link2, List, Merge, Paperclip, Pencil, Search, SquareCheckBig, Trash2, Unlink, Upload, X,
} from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isNative } from '../native.js';
import { api } from '../api.js';
import {
  KINDS, fileMeta, fileUrl, formatDay, formatSize, openAttachment, previewMode, previewUrl,
} from '../attachments.js';
import AttachmentThumb from './AttachmentThumb.vue';
import TaskPicker from './TaskPicker.vue';
import ProjectOptions from './ProjectOptions.vue';

const props = defineProps({
  tasks: { type: Array, required: true },
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
  version: { type: Number, default: 0 }, // bumped by the app when files were added elsewhere
});
const emit = defineEmits(['open-task', 'changed', 'error', 'notice']);

const saved = (k, d) => localStorage.getItem(`taskman.library.${k}`) ?? d;
const mode = ref(saved('mode', 'grid'));
watch(mode, (m) => localStorage.setItem('taskman.library.mode', m));
const q = ref('');
const kind = ref('');
const unlinked = ref(false);
const duplicates = ref(false);
const client = ref('all');
const project = ref('all');
const sort = ref('recent');
const items = ref([]);
const stats = ref(null);
const loading = ref(true);
const selected = ref(null);
const renaming = ref(null);
const linking = ref(false);
const fileInput = ref(null);

const taskById = computed(() => Object.fromEntries(props.tasks.map((t) => [t.id, t])));
const projectById = computed(() => Object.fromEntries(props.projects.map((p) => [p.id, p])));
const projectsShown = computed(() => (typeof client.value === 'number'
  ? props.projects.filter((p) => p.client_id === client.value) : props.projects));
const taskColor = (t) => projectById.value[t.project_id]?.color ?? '#9ca3af';

let reqId = 0;
async function load() {
  const id = ++reqId;
  const filters = {};
  if (q.value.trim()) filters.q = q.value.trim();
  if (kind.value) filters.kind = kind.value;
  if (unlinked.value) filters.unlinked = '1';
  if (duplicates.value) filters.duplicates = '1';
  if (client.value !== 'all') filters.client_id = client.value;
  if (project.value !== 'all') filters.project_id = project.value;
  if (sort.value !== 'recent') filters.sort = sort.value;
  try {
    const [list, s] = await Promise.all([api.attachments(filters), api.attachmentStats()]);
    if (id !== reqId) return;
    items.value = list;
    stats.value = s;
    if (selected.value) selected.value = list.find((a) => a.id === selected.value.id) ?? null;
    // Keep only picked files still shown.
    const shown = new Set(list.map((a) => a.id));
    picked.value = new Set([...picked.value].filter((x) => shown.has(x)));
    if (duplicates.value && !list.length) duplicates.value = false;
  } catch (e) {
    emit('error', e.message);
  } finally {
    loading.value = false;
  }
}
let timer = null;
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 250); });
watch([kind, unlinked, duplicates, client, project, sort, () => props.version], load);
watch(client, () => { if (!projectsShown.value.some((p) => p.id === project.value)) project.value = 'all'; });
onMounted(load);

function setKind(k) {
  unlinked.value = false;
  duplicates.value = false;
  kind.value = k;
}
function setSpecial(which) {
  kind.value = '';
  const on = which === 'unlinked' ? !unlinked.value : !duplicates.value;
  unlinked.value = which === 'unlinked' && on;
  duplicates.value = which === 'duplicates' && on;
}

/* Multiple selection: « Sélectionner », Ctrl/Cmd+clic, Maj+clic for a range. */
const selecting = ref(false);
const picked = ref(new Set());
const bulkLinking = ref(false);
let lastIndex = null;
const pickedList = computed(() => items.value.filter((a) => picked.value.has(a.id)));
const allPicked = computed(() => items.value.length > 0 && picked.value.size === items.value.length);
const pickedBytes = computed(() => pickedList.value.reduce((n, a) => n + a.size, 0));

function stopSelecting() {
  selecting.value = false;
  picked.value = new Set();
  lastIndex = null;
}
function startSelecting() {
  selecting.value = true;
  selected.value = null;
}
function togglePick(a, index, range = false) {
  const next = new Set(picked.value);
  if (range && lastIndex !== null) {
    const [from, to] = index < lastIndex ? [index, lastIndex] : [lastIndex, index];
    items.value.slice(from, to + 1).forEach((x) => next.add(x.id));
  } else if (next.has(a.id)) next.delete(a.id);
  else next.add(a.id);
  lastIndex = index;
  picked.value = next;
}
function pickAll() {
  picked.value = allPicked.value ? new Set() : new Set(items.value.map((a) => a.id));
}

function clickItem(a, index, event) {
  if (selecting.value || event.ctrlKey || event.metaKey || (event.shiftKey && lastIndex !== null)) {
    if (!selecting.value) startSelecting();
    togglePick(a, index, event.shiftKey);
    return;
  }
  selected.value = a;
  renaming.value = null;
  lastIndex = index;
}

const onKey = (e) => {
  if (e.key === 'Escape' && selecting.value && !document.querySelector('.picker-backdrop, .preview-backdrop, .backdrop')) {
    e.stopImmediatePropagation();
    stopSelecting();
  }
};
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

async function bulk(action, { taskId, confirmText, done } = {}) {
  const ids = [...picked.value];
  if (!ids.length) return;
  if (confirmText && !confirm(confirmText)) return;
  await act(async () => {
    await api.bulkAttachments(action, ids, taskId);
    if (action === 'delete') stopSelecting();
    await load();
    emit('changed');
    if (done) emit('notice', done);
  });
}

const bulkDelete = () => {
  const linked = pickedList.value.filter((a) => a.tasks.length).length;
  bulk('delete', {
    confirmText: `Supprimer définitivement ${plural(picked.value.size, 'fichier')} ?${linked ? `\n${linked} sont joints à des tâches et en seront retirés.` : ''}`,
    done: `${plural(picked.value.size, 'fichier')} supprimé${picked.value.size > 1 ? 's' : ''}`,
  });
};
const bulkUnlink = () => bulk('unlink', {
  confirmText: `Retirer ${plural(picked.value.size, 'fichier')} de toutes leurs tâches ? Ils restent dans la bibliothèque.`,
  done: 'Fichiers retirés des tâches',
});
const bulkLink = (task) => {
  bulkLinking.value = false;
  bulk('link', { taskId: task.id, done: `${plural(picked.value.size, 'fichier')} joint${picked.value.size > 1 ? 's' : ''} à « ${task.title} »` });
};
function bulkZip() {
  const link = document.createElement('a');
  link.href = api.attachmentsZipUrl([...picked.value]);
  link.click();
}

/** Duplicates view: the first copy of each group is the one kept by « Fusionner ». */
const keptIds = computed(() => {
  const seen = new Set();
  const kept = new Set();
  for (const a of items.value) {
    if (a.sha256 && !seen.has(a.sha256)) {
      seen.add(a.sha256);
      kept.add(a.id);
    }
  }
  return kept;
});
const merge = () => act(async () => {
  const n = stats.value?.duplicates ?? 0;
  if (!confirm(`Fusionner les doublons ? ${plural(n, 'copie')} en trop ${n > 1 ? 'seront supprimées' : 'sera supprimée'} ; la copie gardée reste jointe à toutes leurs tâches.`)) return;
  const { count } = await api.bulkAttachments('merge');
  duplicates.value = false;
  await load();
  emit('changed');
  emit('notice', `${plural(count, 'doublon')} fusionné${count > 1 ? 's' : ''}`);
});
const deleteAllUnlinked = () => {
  picked.value = new Set(items.value.map((a) => a.id));
  selecting.value = true;
  bulkDelete();
};

async function upload(files) {
  if (!files.length) return;
  let ok = 0;
  for (const f of files) {
    try {
      await api.uploadAttachment(f);
      ok++;
    } catch (e) {
      emit('error', `${f.name} : ${e.message}`);
    }
  }
  if (ok) await load();
}
defineExpose({ upload });

function onPick(e) {
  upload([...e.target.files]);
  e.target.value = '';
}

const replace = (a) => {
  items.value = items.value.map((x) => (x.id === a.id ? a : x));
  if (selected.value?.id === a.id) selected.value = a;
};

async function act(fn) {
  try {
    await fn();
  } catch (e) {
    emit('error', e.message);
  }
}

const rename = () => act(async () => {
  const name = renaming.value?.trim();
  if (name && name !== selected.value.name) replace(await api.renameAttachment(selected.value.id, name));
  renaming.value = null;
});

const unlink = (t) => act(async () => {
  replace(await api.unlinkAttachment(selected.value.id, t.id));
  emit('changed');
});

const linkTo = (task) => act(async () => {
  linking.value = false;
  replace(await api.linkAttachment(selected.value.id, task.id));
  emit('changed');
});

const remove = () => act(async () => {
  const a = selected.value;
  const where = a.tasks.length ? `\nElle est jointe à ${a.tasks.length} tâche${a.tasks.length > 1 ? 's' : ''}, elle en sera retirée.` : '';
  if (!confirm(`Supprimer définitivement « ${a.name} » ?${where}`)) return;
  await api.deleteAttachment(a.id);
  selected.value = null;
  await load();
  emit('changed');
});

/** Opens the task editor; on narrow screens the panel would cover it, so it closes first. */
function openTask(t) {
  if (window.matchMedia('(max-width: 1100px)').matches) selected.value = null;
  emit('open-task', taskById.value[t.id]);
}

const open = (download) => act(() => openAttachment(selected.value, { download }));
</script>

<template>
  <div class="library" :class="{ 'with-panel': selected, selecting }">
    <div class="library-main">
      <div class="library-toolbar">
        <span v-if="stats" class="hint">{{ stats.count }} fichier{{ stats.count > 1 ? 's' : '' }} · {{ formatSize(stats.bytes) }}</span>
        <span class="spacer"></span>
        <button v-if="!selecting" class="with-icon" title="Sélectionner plusieurs fichiers (ou Ctrl+clic)" :disabled="!items.length" @click="startSelecting">
          <SquareCheckBig :size="17" aria-hidden="true" /><span class="hide-mobile">Sélectionner</span>
        </button>
        <button v-else class="with-icon" @click="stopSelecting"><X :size="17" aria-hidden="true" /><span class="hide-mobile">Terminer</span></button>
        <div class="segmented" role="group" aria-label="Affichage">
          <button :aria-pressed="mode === 'grid'" title="Grille" aria-label="Grille" @click="mode = 'grid'"><LayoutGrid :size="18" /></button>
          <button :aria-pressed="mode === 'list'" title="Liste" aria-label="Liste" @click="mode = 'list'"><List :size="18" /></button>
        </div>
        <button class="primary with-icon" @click="fileInput.click()"><Upload :size="17" aria-hidden="true" /><span class="hide-mobile">Ajouter</span></button>
        <input ref="fileInput" type="file" multiple hidden @change="onPick" />
      </div>
      <div class="library-filters">
        <label class="search-field">
          <Search :size="16" aria-hidden="true" />
          <input v-model="q" type="search" placeholder="Rechercher un nom de fichier ou une tâche…" aria-label="Rechercher" />
        </label>
        <select v-if="clients.length" v-model="client" aria-label="Client">
          <option value="all">Tous les clients</option>
          <option v-for="c in clients" :key="c.id" :value="c.id">{{ c.name }}</option>
          <option value="none">Sans client</option>
        </select>
        <select v-model="project" aria-label="Projet">
          <option value="all">Tous les projets</option>
          <ProjectOptions :projects="projectsShown" :clients="typeof client === 'number' ? [] : clients" />
          <option value="none">Tâches sans projet</option>
        </select>
        <select v-model="sort" aria-label="Tri">
          <option value="recent">Plus récentes</option>
          <option value="oldest">Plus anciennes</option>
          <option value="name">Nom</option>
          <option value="size">Taille</option>
        </select>
      </div>
      <div class="fchips">
        <button class="fchip" :class="{ on: !kind && !unlinked && !duplicates }" @click="setKind('')">Tout<template v-if="stats"> · {{ stats.count }}</template></button>
        <button v-for="k in KINDS" :key="k.key" class="fchip" :class="{ on: kind === k.key && !unlinked && !duplicates }" @click="setKind(k.key)">
          <component :is="k.icon" :size="13" aria-hidden="true" />{{ k.label }}<template v-if="stats"> · {{ stats.kinds[k.key] }}</template>
        </button>
        <button v-if="stats?.unlinked" class="fchip" :class="{ on: unlinked }" @click="setSpecial('unlinked')">
          <Unlink :size="13" aria-hidden="true" />Non liées · {{ stats.unlinked }}
        </button>
        <button v-if="stats?.duplicates || duplicates" class="fchip warn" :class="{ on: duplicates }" @click="setSpecial('duplicates')">
          <Copy :size="13" aria-hidden="true" />Doublons · {{ stats?.duplicates ?? 0 }}
        </button>
      </div>
      <div v-if="duplicates && items.length" class="lib-banner">
        <span>{{ plural(stats?.duplicates ?? 0, 'copie') }} en trop (même contenu). Fusionner garde la plus ancienne de chaque groupe, jointe à toutes leurs tâches.</span>
        <button class="primary with-icon" @click="merge"><Merge :size="16" aria-hidden="true" />Fusionner les doublons</button>
      </div>
      <div v-else-if="unlinked && items.length && !selecting" class="lib-banner">
        <span>{{ plural(items.length, 'fichier') }} rattaché{{ items.length > 1 ? 's' : '' }} à aucune tâche.</span>
        <button class="with-icon danger-outline" @click="deleteAllUnlinked"><Trash2 :size="16" aria-hidden="true" />Tout supprimer</button>
      </div>

      <ul v-if="items.length" :class="mode === 'grid' ? 'lib-grid' : 'lib-list'">
        <li v-for="(a, i) in items" :key="a.id">
          <button
            class="lib-item" :class="{ on: !selecting && selected?.id === a.id, picked: picked.has(a.id) }"
            :aria-pressed="selecting ? picked.has(a.id) : undefined" @click="clickItem(a, i, $event)"
          >
            <span class="lib-thumb">
              <AttachmentThumb :attachment="a" :icon-size="mode === 'grid' ? 28 : 20" />
              <span v-if="selecting" class="pick-box" aria-hidden="true"><Check v-if="picked.has(a.id)" :size="14" /></span>
              <span v-if="duplicates && a.sha256" class="dup-badge" :class="{ kept: keptIds.has(a.id) }">{{ keptIds.has(a.id) ? 'Gardée' : 'Doublon' }}</span>
            </span>
            <span class="lib-text">
              <span class="att-name">{{ a.name }}</span>
              <span class="hint">{{ fileMeta(a) }} · {{ formatDay(a.created_at) }}</span>
              <span class="lib-tags">
                <span v-for="t in a.tasks.slice(0, 2)" :key="t.id" class="ttag" :class="{ done: t.done }"><i class="dot" :style="{ background: taskColor(t) }"></i>{{ t.title }}</span>
                <span v-if="a.tasks.length > 2" class="ttag">+{{ a.tasks.length - 2 }}</span>
                <span v-if="!a.tasks.length" class="ttag unlinked"><Unlink :size="11" aria-hidden="true" />Non liée</span>
              </span>
            </span>
          </button>
        </li>
      </ul>
      <div v-if="selecting" class="bulk-bar" role="toolbar" aria-label="Actions sur la sélection">
        <span class="bulk-count"><b>{{ picked.size }}</b> sélectionné{{ picked.size > 1 ? 's' : '' }}<span v-if="picked.size" class="hint hide-mobile"> · {{ formatSize(pickedBytes) }}</span></span>
        <button class="link-btn" @click="pickAll">{{ allPicked ? 'Aucun' : `Tout (${items.length})` }}</button>
        <span class="spacer"></span>
        <button class="with-icon" :disabled="!picked.size" title="Lier à une tâche" @click="bulkLinking = true"><Link2 :size="16" aria-hidden="true" /><span class="hide-mobile">Lier à une tâche</span></button>
        <button class="with-icon" :disabled="!pickedList.some((a) => a.tasks.length)" title="Retirer de leurs tâches" @click="bulkUnlink"><Unlink :size="16" aria-hidden="true" /><span class="hide-mobile">Retirer des tâches</span></button>
        <button v-if="!isNative()" class="with-icon" :disabled="!picked.size" title="Télécharger en zip" @click="bulkZip"><Download :size="16" aria-hidden="true" /><span class="hide-mobile">Zip</span></button>
        <button class="with-icon danger-fill" :disabled="!picked.size" title="Supprimer" @click="bulkDelete"><Trash2 :size="16" aria-hidden="true" /><span class="hide-mobile">Supprimer</span></button>
      </div>
      <div v-else-if="!loading && !items.length" class="empty">
        <Paperclip :size="36" aria-hidden="true" />
        <span v-if="stats?.count">Aucun fichier ne correspond.</span>
        <span v-else>Aucune pièce jointe pour l’instant. Ajoutez-en depuis une tâche, ou glissez des fichiers ici.</span>
      </div>
    </div>

    <aside v-if="selected && !selecting" class="lib-panel">
      <header class="lib-panel-head">
        <strong>Aperçu</strong><span class="spacer"></span>
        <button class="icon" title="Fermer" aria-label="Fermer" @click="selected = null"><X :size="20" /></button>
      </header>
      <div class="lib-preview">
        <img v-if="previewMode(selected) === 'image'" :src="fileUrl(selected)" :alt="selected.name" />
        <iframe v-else-if="previewMode(selected) === 'frame'" :key="selected.id" :src="previewUrl(selected)" :title="selected.name"></iframe>
        <AttachmentThumb v-else :attachment="selected" :icon-size="48" />
      </div>
      <form v-if="renaming !== null" class="rename" @submit.prevent="rename">
        <input v-model="renaming" maxlength="200" aria-label="Nouveau nom" autofocus />
        <button class="primary">OK</button>
        <button type="button" @click="renaming = null">Annuler</button>
      </form>
      <div v-else>
        <div class="lib-panel-name">{{ selected.name }}</div>
        <div class="hint">
          {{ fileMeta(selected) }}<template v-if="selected.width"> · {{ selected.width }}×{{ selected.height }}</template>
          · ajoutée le {{ new Date(selected.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) }}
        </div>
      </div>
      <div>
        <div class="hint lib-panel-label">Liée à</div>
        <ul class="lib-links">
          <li v-for="t in selected.tasks" :key="t.id">
            <button class="lib-task" :class="{ done: t.done }" :disabled="!taskById[t.id]" @click="openTask(t)">
              <i class="dot" :style="{ background: taskColor(t) }"></i><span>{{ t.title }}</span>
            </button>
            <button class="icon" title="Retirer de cette tâche" aria-label="Retirer de cette tâche" @click="unlink(t)"><X :size="15" /></button>
          </li>
        </ul>
        <button class="with-icon wide-btn" @click="linking = true"><Link2 :size="15" aria-hidden="true" />Lier à {{ selected.tasks.length ? 'une autre' : 'une' }} tâche</button>
      </div>
      <div class="lib-actions">
        <button class="with-icon" @click="open(false)"><ExternalLink :size="15" aria-hidden="true" />Ouvrir</button>
        <button class="with-icon" @click="open(true)"><Download :size="15" aria-hidden="true" />Télécharger</button>
        <button class="with-icon" @click="renaming = selected.name"><Pencil :size="15" aria-hidden="true" />Renommer</button>
        <button class="with-icon danger" @click="remove"><Trash2 :size="15" aria-hidden="true" />Supprimer</button>
      </div>
    </aside>
    <TaskPicker
      v-if="bulkLinking" :tasks="tasks" :projects="projects" @pick="bulkLink" @close="bulkLinking = false"
    />
    <TaskPicker
      v-if="linking" :tasks="tasks" :projects="projects" :exclude="selected?.tasks.map((t) => t.id) ?? []"
      @pick="linkTo" @close="linking = false"
    />
  </div>
</template>
