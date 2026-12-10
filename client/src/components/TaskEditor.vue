<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { api } from '../api.js';
import { ExternalLink, FolderInput, Link, Maximize2, Minimize2, RotateCcw, X } from 'lucide-vue-next';
import { REMINDER_CHOICES, fromLocalInput, toLocalInput } from '../dates.js';
import { linkLabel } from '../links.js';
import MoveSheet from './MoveSheet.vue';
import ProjectOptions from './ProjectOptions.vue';
import RichTextEditor from './RichTextEditor.vue';
import TaskAttachments from './TaskAttachments.vue';
import { filesFromEvent, hasFiles } from '../attachments.js';
import { IMPORTANCES, PRIORITIES } from '../priorityUi.js';
import CriteriaPill from './CriteriaPill.vue';

const props = defineProps({
  task: { type: Object, required: true },
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
  defaultReminder: { type: Number, default: 60 },
});
const emit = defineEmits(['save', 'delete', 'close', 'attachments', 'error']);
const attachments = ref(null);
const dropping = ref(false);

// Window size: resizable from its bottom-right corner, or full screen. Both are remembered.
const SIZE_KEY = 'taskman.taskDialog';
const stored = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}');
const full = ref(Boolean(stored.full));
const size = ref(stored.width && stored.height ? { width: stored.width, height: stored.height } : null);
const dialog = ref(null);
const notesMax = ref(null); // the notes grow with the window
const remember = () => localStorage.setItem(SIZE_KEY, JSON.stringify({ full: full.value, ...(size.value ?? {}) }));
function toggleFull() {
  full.value = !full.value;
  remember();
}
function resetSize() {
  size.value = null;
  full.value = false;
  localStorage.removeItem(SIZE_KEY);
  if (dialog.value) dialog.value.style.width = dialog.value.style.height = '';
}
const dialogStyle = computed(() => (full.value || !size.value ? {} : { width: `${size.value.width}px`, height: `${size.value.height}px` }));
let observer;
let settled = false;
onMounted(() => {
  observer = new ResizeObserver(() => {
    const el = dialog.value;
    if (!el) return;
    notesMax.value = Math.max(160, el.clientHeight - 470);
    // A size change made with the corner handle (not by opening, content or full screen) is kept.
    const { width, height } = el.style;
    if (settled && !full.value && width && height) {
      size.value = { width: parseInt(width, 10), height: parseInt(height, 10) };
      remember();
    }
  });
  observer.observe(dialog.value);
  setTimeout(() => { settled = true; }, 300);
});
onBeforeUnmount(() => observer?.disconnect());
const canResize = window.matchMedia('(min-width: 761px)').matches;

/** Picture inserted in the notes: stored as an attachment of the task (linked on save for a new task). */
async function uploadImage(file) {
  const a = await api.uploadAttachment(file, props.task.id ?? null);
  if (props.task.id) attachments.value?.added(a);
  return `/api/attachments/${a.id}/file`;
}

/** Files dropped anywhere on the editor go to its attachments. */
function onDrop(event) {
  dropping.value = false;
  attachments.value?.addFiles(filesFromEvent(event));
}

const isNew = !props.task.id;
const form = reactive({
  title: props.task.title ?? '',
  notes: props.task.notes ?? '',
  link: props.task.link ?? '',
  project_id: props.task.project_id ?? null,
  due: toLocalInput(props.task.due_at),
  reminder_minutes: props.task.id ? props.task.reminder_minutes : props.defaultReminder,
  done: props.task.done ?? false,
  stage_id: props.task.stage_id ?? null,
  priority: props.task.priority ?? 'medium',
  importance: props.task.importance ?? 'none',
});
// The stage can be picked only within the task's current project; a new project starts in Todo.
const stages = computed(() => (props.task.id && form.project_id === props.task.project_id
  ? props.projects.find((p) => p.id === form.project_id)?.stages ?? [] : []));
function pickStage() {
  form.done = stages.value.find((s) => s.id === form.stage_id)?.kind === 'done';
}
const error = ref('');
const showMove = ref(false);

/** « Déplacer vers… »: changes the project and saves the task with its other edits. */
function moveTo(projectId) {
  showMove.value = false;
  form.project_id = projectId;
  form.stage_id = null;
  save();
}

/** The typed link as a full URL ("jira.x.fr/…" gets https://), '' when empty, null when invalid. */
const normalizedLink = computed(() => {
  const v = form.link.trim();
  if (!v) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
});

function save() {
  if (!form.title.trim()) {
    error.value = 'Le titre est obligatoire.';
    return;
  }
  if (normalizedLink.value === null) {
    error.value = 'Le lien doit être une adresse web, par ex. https://…';
    return;
  }
  const due_at = fromLocalInput(form.due);
  const data = {
    title: form.title.trim(),
    notes: form.notes,
    link: normalizedLink.value,
    project_id: form.project_id,
    due_at,
    reminder_minutes: due_at ? form.reminder_minutes : null,
    done: form.done,
    priority: form.priority,
    importance: form.importance,
  };
  if (stages.value.length && form.stage_id !== props.task.stage_id
    && form.done === (stages.value.find((s) => s.id === form.stage_id)?.kind === 'done')) {
    data.stage_id = form.stage_id;
  }
  if (isNew) data.attachments = attachments.value?.takePending();
  emit('save', data);
}
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <form
      ref="dialog" class="dialog task-dialog" :class="{ dropping, full, urgent: form.priority === 'urgent', sized: Boolean(size) && !full }" :style="[dialogStyle, notesMax && (full || size) ? { '--notes-max': `${notesMax}px` } : {}]"
      data-file-zone @submit.prevent="save"
      @dragover="hasFiles($event) && (dropping = true)" @dragleave.self="dropping = false" @drop.prevent="onDrop"
    >
      <div class="dialog-head">
        <h2>{{ isNew ? 'Nouvelle tâche' : 'Modifier la tâche' }}</h2>
        <span class="crit-pills">
          <CriteriaPill v-model="form.priority" :options="PRIORITIES" title="Priorité" />
          <CriteriaPill v-model="form.importance" :options="IMPORTANCES" title="Importance" empty-key="none" />
        </span>
        <span class="spacer"></span>
        <button v-if="canResize && (size || full)" type="button" class="icon" title="Taille par défaut" aria-label="Taille par défaut" @click="resetSize">
          <RotateCcw :size="16" />
        </button>
        <button v-if="canResize" type="button" class="icon" :title="full ? 'Réduire' : 'Plein écran'" :aria-label="full ? 'Réduire' : 'Plein écran'" @click="toggleFull">
          <Minimize2 v-if="full" :size="17" /><Maximize2 v-else :size="17" />
        </button>
        <button type="button" class="icon" title="Fermer sans enregistrer" aria-label="Fermer sans enregistrer" @click="emit('close')">
          <X :size="19" />
        </button>
      </div>
      <label>
        Titre
        <input v-model="form.title" required autofocus maxlength="500" />
      </label>
      <label>
        Lien
        <span class="link-field">
          <Link :size="16" class="link-icon" aria-hidden="true" />
          <input v-model="form.link" type="text" inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://… (ticket Jira, doc, page web)" maxlength="2000" />
          <a
            v-if="normalizedLink" class="link-open" :href="normalizedLink" target="_blank" rel="noopener noreferrer"
            :title="`Ouvrir ${normalizedLink}`"
          ><ExternalLink :size="15" aria-hidden="true" />{{ linkLabel(normalizedLink) }}</a>
        </span>
        <span v-if="normalizedLink === null" class="field-error">Adresse non valide</span>
      </label>
      <div class="field">
        <span class="field-label">Notes</span>
        <RichTextEditor v-model="form.notes" :upload-image="uploadImage" />
      </div>
      <TaskAttachments ref="attachments" :task-id="task.id ?? null" @count="emit('attachments', $event)" @error="emit('error', $event)" />
      <div class="field">
        <label for="task-project" class="field-label">Projet</label>
        <span class="project-field">
          <select id="task-project" v-model="form.project_id">
            <option :value="null">Sans projet</option>
            <ProjectOptions :projects="projects" :clients="clients" />
          </select>
          <button v-if="!isNew" type="button" class="with-icon" @click="showMove = true">
            <FolderInput :size="16" aria-hidden="true" />Déplacer vers…
          </button>
        </span>
      </div>
      <label v-if="stages.length">
        Étape
        <select v-model="form.stage_id" @change="pickStage">
          <option v-for="s in stages" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select>
      </label>
      <div class="row">
        <label>
          Échéance
          <input v-model="form.due" type="datetime-local" />
        </label>
        <label>
          Rappel
          <select v-model="form.reminder_minutes" :disabled="!form.due">
            <option v-for="c in REMINDER_CHOICES" :key="String(c.value)" :value="c.value">{{ c.label }}</option>
          </select>
        </label>
      </div>
      <label v-if="!isNew" class="check">
        <input v-model="form.done" type="checkbox" /> Terminée
      </label>
      <p v-if="error" class="error">{{ error }}</p>
      <div class="actions">
        <button v-if="!isNew" type="button" class="danger" @click="emit('delete')">Supprimer</button>
        <span class="spacer"></span>
        <button type="button" @click="emit('close')">Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>
    <MoveSheet
      v-if="showMove" :title="form.title" :current="task.project_id ?? null" :projects="projects" :clients="clients"
      @pick="moveTo" @close="showMove = false"
    />
  </div>
</template>
