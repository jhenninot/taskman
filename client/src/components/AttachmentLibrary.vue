<script setup>
import {
  Download, ExternalLink, LayoutGrid, Link2, List, Paperclip, Pencil, Search, Trash2, Unlink, Upload, X,
} from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import {
  KINDS, fileMeta, fileUrl, formatDay, formatSize, openAttachment, previewMode, previewUrl,
} from '../attachments.js';
import AttachmentThumb from './AttachmentThumb.vue';
import TaskPicker from './TaskPicker.vue';

const props = defineProps({
  tasks: { type: Array, required: true },
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
  version: { type: Number, default: 0 }, // bumped by the app when files were added elsewhere
});
const emit = defineEmits(['open-task', 'changed', 'error']);

const saved = (k, d) => localStorage.getItem(`taskman.library.${k}`) ?? d;
const mode = ref(saved('mode', 'grid'));
watch(mode, (m) => localStorage.setItem('taskman.library.mode', m));
const q = ref('');
const kind = ref('');
const unlinked = ref(false);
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
  if (client.value !== 'all') filters.client_id = client.value;
  if (project.value !== 'all') filters.project_id = project.value;
  if (sort.value !== 'recent') filters.sort = sort.value;
  try {
    const [list, s] = await Promise.all([api.attachments(filters), api.attachmentStats()]);
    if (id !== reqId) return;
    items.value = list;
    stats.value = s;
    if (selected.value) selected.value = list.find((a) => a.id === selected.value.id) ?? null;
  } catch (e) {
    emit('error', e.message);
  } finally {
    loading.value = false;
  }
}
let timer = null;
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 250); });
watch([kind, unlinked, client, project, sort, () => props.version], load);
watch(client, () => { if (!projectsShown.value.some((p) => p.id === project.value)) project.value = 'all'; });
onMounted(load);

function setKind(k) {
  unlinked.value = false;
  kind.value = k;
}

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
  <div class="library" :class="{ 'with-panel': selected }">
    <div class="library-main">
      <div class="library-toolbar">
        <span v-if="stats" class="hint">{{ stats.count }} fichier{{ stats.count > 1 ? 's' : '' }} · {{ formatSize(stats.bytes) }}</span>
        <span class="spacer"></span>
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
          <option v-for="p in projectsShown" :key="p.id" :value="p.id">{{ p.name }}</option>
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
        <button class="fchip" :class="{ on: !kind && !unlinked }" @click="setKind('')">Tout<template v-if="stats"> · {{ stats.count }}</template></button>
        <button v-for="k in KINDS" :key="k.key" class="fchip" :class="{ on: kind === k.key && !unlinked }" @click="setKind(k.key)">
          <component :is="k.icon" :size="13" aria-hidden="true" />{{ k.label }}<template v-if="stats"> · {{ stats.kinds[k.key] }}</template>
        </button>
        <button v-if="stats?.unlinked" class="fchip" :class="{ on: unlinked }" @click="kind = ''; unlinked = !unlinked">
          <Unlink :size="13" aria-hidden="true" />Non liées · {{ stats.unlinked }}
        </button>
      </div>

      <ul v-if="items.length" :class="mode === 'grid' ? 'lib-grid' : 'lib-list'">
        <li v-for="a in items" :key="a.id">
          <button class="lib-item" :class="{ on: selected?.id === a.id }" @click="selected = a; renaming = null">
            <span class="lib-thumb"><AttachmentThumb :attachment="a" :icon-size="mode === 'grid' ? 28 : 20" /></span>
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
      <div v-else-if="!loading" class="empty">
        <Paperclip :size="36" aria-hidden="true" />
        <span v-if="stats?.count">Aucun fichier ne correspond.</span>
        <span v-else>Aucune pièce jointe pour l’instant. Ajoutez-en depuis une tâche, ou glissez des fichiers ici.</span>
      </div>
    </div>

    <aside v-if="selected" class="lib-panel">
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
      v-if="linking" :tasks="tasks" :projects="projects" :exclude="selected?.tasks.map((t) => t.id) ?? []"
      @pick="linkTo" @close="linking = false"
    />
  </div>
</template>
