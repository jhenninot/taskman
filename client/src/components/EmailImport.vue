<script setup>
import { Mail, Paperclip, Search } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../api.js';
import { fromLocalInput } from '../dates.js';
import { readEmail } from '../email.js';
import { useEscape } from '../escape.js';
import { fileLook, formatSize } from '../attachments.js';
import RichTextEditor from './RichTextEditor.vue';
import ProjectOptions from './ProjectOptions.vue';
import CriteriaPill from './CriteriaPill.vue';
import { IMPORTANCES, PRIORITIES } from '../priorityUi.js';

/**
 * Email dropped from Outlook: create a task from it (subject → title, body → notes, attachments
 * picked one by one) or attach it to an existing task.
 */
const props = defineProps({
  file: { type: Object, required: true },
  mode: { type: String, default: 'create' }, // 'create' | 'attach'
  task: { type: Object, default: null }, // task it was dropped on
  tasks: { type: Array, required: true },
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
  projectId: { type: Number, default: null }, // project shown when it was dropped
});
const emit = defineEmits(['created', 'attached', 'close']);

const mode = ref(props.task ? 'attach' : props.mode);
const mail = ref(null);
const error = ref('');
const busy = ref(false);
const form = reactive({ title: '', notes: '', project_id: props.projectId, stage_id: null, due: '', priority: 'medium', importance: 'none' });
const picked = reactive({}); // attachment index → checked
const keepOriginal = ref(false);
const target = ref(props.task);
const q = ref('');

onMounted(async () => {
  try {
    const m = await readEmail(props.file);
    mail.value = m;
    form.title = m.title;
    form.notes = m.notes;
    switchMode(mode.value);
  } catch (e) {
    error.value = e.message;
  }
});

function close() {
  if (mail.value) api.emailForget(mail.value.token).catch(() => {});
  emit('close');
}
useEscape(close);

const fromLine = computed(() => {
  const m = mail.value;
  if (!m) return '';
  const who = m.from.name || m.from.email;
  const when = m.date ? new Date(m.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return [who && `De : ${who}`, when && `reçu le ${when}`].filter(Boolean).join(' · ');
});
const stages = computed(() => props.projects.find((p) => p.id === form.project_id)?.stages ?? []);
// When creating, pictures of the body stay in the notes: they are not offered again as files.
const listed = computed(() => (mail.value?.attachments ?? []).filter((a) => mode.value === 'attach' || !a.in_notes));
const bodyPictures = computed(() => (mail.value?.attachments ?? []).filter((a) => a.in_notes).length);
const chosen = computed(() => listed.value.filter((a) => picked[a.index]).map((a) => a.index));
const projectById = computed(() => Object.fromEntries(props.projects.map((p) => [p.id, p])));

// « Joindre à une tâche » : open tasks first, then the most recently changed.
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const found = computed(() => {
  const words = fold(q.value).split(/\s+/).filter(Boolean);
  return props.tasks
    .filter((t) => words.every((w) => fold(`${t.title} ${projectById.value[t.project_id]?.name ?? ''}`).includes(w)))
    .sort((a, b) => Number(a.done) - Number(b.done) || (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
    .slice(0, 8);
});

async function uploadImage(file) {
  const a = await api.uploadAttachment(file);
  return `/api/attachments/${a.id}/file`;
}

function switchMode(m) {
  mode.value = m;
  // Attaching: the email itself is what matters, its files are optional. Creating: the reverse.
  keepOriginal.value = m === 'attach';
  if (m === 'attach' && mail.value) for (const a of mail.value.attachments) picked[a.index] = false;
  if (m === 'create' && mail.value) for (const a of mail.value.attachments) picked[a.index] = !a.inline && a.size <= mail.value.max_bytes;
}

async function submit() {
  if (!mail.value || busy.value) return;
  error.value = '';
  busy.value = true;
  try {
    let task = target.value;
    if (mode.value === 'create') {
      task = await api.createTask({
        title: form.title.trim() || 'Email sans objet',
        notes: form.notes,
        project_id: form.project_id,
        stage_id: form.project_id ? form.stage_id : null,
        due_at: form.due ? fromLocalInput(form.due) : null,
        priority: form.priority,
        importance: form.importance,
      });
    } else if (!task) {
      error.value = 'Choisissez une tâche.';
      return;
    }
    // Always called: it also keeps the pictures of the body that are in the notes.
    const result = await api.emailAttach(mail.value.token, { task_id: task.id, attachments: chosen.value, original: keepOriginal.value });
    emit(mode.value === 'create' ? 'created' : 'attached', {
      task, count: result.attachment_ids.length, images: result.images ?? 0, skipped: result.skipped,
    });
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="backdrop email-backdrop" data-file-zone @click.self="close">
    <form class="dialog email-dialog" :class="{ urgent: mode === 'create' && form.priority === 'urgent' }" @submit.prevent="submit">
      <div class="segmented email-modes" role="group" aria-label="Que faire de l'email ?">
        <button type="button" :aria-pressed="mode === 'create'" @click="switchMode('create')">Créer une tâche</button>
        <button type="button" :aria-pressed="mode === 'attach'" @click="switchMode('attach')">Joindre à une tâche</button>
      </div>
      <div class="dialog-head email-head">
        <h2>{{ mode === 'create' ? 'Nouvelle tâche depuis un email' : 'Joindre l’email à une tâche' }}</h2>
        <span v-if="mode === 'create' && mail" class="crit-pills">
          <CriteriaPill v-model="form.priority" :options="PRIORITIES" title="Priorité" />
          <CriteriaPill v-model="form.importance" :options="IMPORTANCES" title="Importance" empty-key="none" />
        </span>
      </div>

      <p v-if="!mail && !error" class="hint">Lecture de l’email…</p>
      <template v-if="mail">
        <p class="hint email-from"><Mail :size="15" aria-hidden="true" />{{ mode === 'create' ? fromLine : mail.subject || 'Email sans objet' }}</p>

        <template v-if="mode === 'create'">
          <label>
            Titre (objet de l’email)
            <input v-model="form.title" required maxlength="500" autofocus />
          </label>
          <div class="row">
            <label>
              Projet
              <select v-model="form.project_id" @change="form.stage_id = null">
                <option :value="null">Sans projet</option>
                <ProjectOptions :projects="projects" :clients="clients" />
              </select>
            </label>
            <label v-if="stages.length">
              Étape
              <select v-model="form.stage_id">
                <option :value="null">{{ stages[0].name }}</option>
                <option v-for="s in stages.slice(1)" :key="s.id" :value="s.id">{{ s.name }}</option>
              </select>
            </label>
            <label>
              Échéance
              <input v-model="form.due" type="datetime-local" />
            </label>
          </div>
          <div class="field">
            <span class="field-label">Notes (corps de l’email)</span>
            <RichTextEditor v-model="form.notes" :upload-image="uploadImage" />
          </div>
        </template>

        <template v-else>
          <div v-if="target" class="email-target">
            <span><span class="dot" :style="{ background: projectById[target.project_id]?.color ?? '#9ca3af' }"></span>{{ target.title }}
              <span class="hint">· {{ projectById[target.project_id]?.name ?? 'Sans projet' }}</span></span>
            <button type="button" @click="target = null">Changer</button>
          </div>
          <template v-else>
            <label class="search-field">
              <Search :size="16" aria-hidden="true" />
              <input v-model="q" type="search" placeholder="Rechercher une tâche…" aria-label="Rechercher une tâche" autofocus />
            </label>
            <ul class="picker-list email-found">
              <li v-for="t in found" :key="t.id">
                <button type="button" class="picker-item" :class="{ done: t.done }" @click="target = t">
                  <i class="dot" :style="{ background: projectById[t.project_id]?.color ?? '#9ca3af' }"></i>
                  <span class="picker-text">
                    <span class="att-name">{{ t.title }}</span>
                    <span class="hint">{{ projectById[t.project_id]?.name ?? 'Sans projet' }}{{ t.done ? ' · terminée' : '' }}</span>
                  </span>
                </button>
              </li>
              <li v-if="!found.length" class="hint picker-empty">Aucune tâche.</li>
            </ul>
          </template>
        </template>

        <div class="field">
          <span class="field-label with-icon"><Paperclip :size="14" aria-hidden="true" />Pièces jointes
            <span v-if="mode === 'create' && bodyPictures" class="hint">· {{ bodyPictures }} image{{ bodyPictures > 1 ? 's' : '' }} du message gardée{{ bodyPictures > 1 ? 's' : '' }} dans les notes</span></span>
          <ul class="email-files">
            <li v-for="a in listed" :key="a.index">
              <label class="check email-file">
                <input v-model="picked[a.index]" type="checkbox" :disabled="a.size > mail.max_bytes" />
                <span class="email-ext" :style="{ background: fileLook(a).bg, color: fileLook(a).fg }">{{ fileLook(a).label }}</span>
                <span class="att-name">{{ a.name }}</span>
                <span v-if="a.inline" class="hint">(image dans le message)</span>
                <span v-if="a.size > mail.max_bytes" class="hint">(trop volumineux)</span>
                <span class="spacer"></span><span class="hint">{{ formatSize(a.size) }}</span>
              </label>
            </li>
            <li>
              <label class="check email-file">
                <input v-model="keepOriginal" type="checkbox" />
                <Mail :size="16" aria-hidden="true" />
                <span class="att-name">{{ mode === 'create' ? 'Joindre aussi l’email d’origine' : 'L’email' }} ({{ mail.format === 'msg' ? '.msg, s’ouvre dans Outlook' : '.eml' }})</span>
                <span class="spacer"></span><span class="hint">{{ formatSize(mail.original.size) }}</span>
              </label>
            </li>
          </ul>
        </div>
      </template>

      <p v-if="error" class="error">{{ error }}</p>
      <div class="actions">
        <span class="spacer"></span>
        <button type="button" @click="close">Annuler</button>
        <button
          class="primary" type="submit"
          :disabled="!mail || busy || (mode === 'attach' && (!target || (!keepOriginal && !chosen.length)))"
        >{{ busy ? 'Envoi…' : mode === 'create' ? 'Créer la tâche' : 'Joindre' }}</button>
      </div>
    </form>
  </div>
</template>
