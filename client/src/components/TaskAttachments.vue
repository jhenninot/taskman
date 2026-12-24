<script setup>
import { Camera, FolderOpen, Library, LoaderCircle, Paperclip, Upload, UploadCloud, X } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '../api.js';
import { fileMeta, filesFromEvent, formatSize } from '../attachments.js';
import AttachmentPicker from './AttachmentPicker.vue';
import AttachmentPreview from './AttachmentPreview.vue';
import AttachmentThumb from './AttachmentThumb.vue';

/**
 * Attachments section of the task editor. For an existing task, every change is saved at once.
 * For a new task, files wait in `pending` and the editor sends them with the task (see takePending).
 */
const props = defineProps({
  taskId: { type: Number, default: null },
  readonly: { type: Boolean, default: false }, // files can only be opened; nothing is shown without any
});
const emit = defineEmits(['count', 'error']);

const items = ref([]); // attachments of the task (or library files picked for a new task)
const pendingFiles = ref([]); // new task: File objects to upload after creation
const uploading = ref([]); // { key, name } being sent
const showPicker = ref(false);
const previewing = ref(null);
const fileInput = ref(null);
const photoInput = ref(null);

const total = computed(() => items.value.reduce((n, a) => n + a.size, 0) + pendingFiles.value.reduce((n, f) => n + f.size, 0));
const count = computed(() => items.value.length + pendingFiles.value.length);
const report = () => emit('count', items.value.length);

onMounted(async () => {
  if (props.taskId) items.value = await api.attachments({ task_id: props.taskId }).catch(() => []);
  if (!props.readonly) document.addEventListener('paste', onPaste);
});
onBeforeUnmount(() => document.removeEventListener('paste', onPaste));

let seq = 0;
async function addFiles(files) {
  if (!files.length) return;
  if (!props.taskId) {
    pendingFiles.value.push(...files);
    return;
  }
  await Promise.all(files.map(async (file) => {
    const key = ++seq;
    uploading.value.push({ key, name: file.name });
    try {
      items.value.push(await api.uploadAttachment(file, props.taskId));
      report();
    } catch (e) {
      emit('error', `${file.name} : ${e.message}`);
    } finally {
      uploading.value = uploading.value.filter((u) => u.key !== key);
    }
  }));
}

function onPick(event) {
  addFiles([...event.target.files]);
  event.target.value = '';
}

/** Ctrl+V of a screenshot or copied files anywhere in the editor. Text pastes are left to the fields. */
function onPaste(event) {
  if (event.defaultPrevented) return; // already taken by the notes (picture pasted in the text)
  const files = filesFromEvent(event);
  if (!files.length) return;
  event.preventDefault();
  addFiles(files);
}

async function fromLibrary(list) {
  showPicker.value = false;
  if (!props.taskId) {
    items.value.push(...list);
    return;
  }
  try {
    for (const a of list) items.value.push(await api.linkAttachment(a.id, props.taskId));
    report();
  } catch (e) {
    emit('error', e.message);
  }
}

async function remove(a) {
  if (props.taskId) {
    try {
      await api.unlinkAttachment(a.id, props.taskId);
    } catch (e) {
      emit('error', e.message);
      return;
    }
  }
  items.value = items.value.filter((x) => x !== a);
  report();
}

/** New task: what to send once it exists. */
function takePending() {
  return { files: [...pendingFiles.value], linkIds: items.value.map((a) => a.id) };
}

/** A file uploaded elsewhere for this task (picture inserted in the notes). */
function added(a) {
  if (items.value.some((x) => x.id === a.id)) return;
  items.value.push(a);
  report();
}

defineExpose({ addFiles, takePending, added });
</script>

<template>
  <div v-if="!readonly || count" class="field attachments">
    <div class="att-head">
      <span class="field-label with-icon"><Paperclip :size="15" aria-hidden="true" />Pièces jointes<span v-if="count" class="hint">&nbsp;({{ count }} · {{ formatSize(total) }})</span></span>
      <span class="spacer"></span>
      <button v-if="!readonly" type="button" class="with-icon small hide-touch" @click="showPicker = true"><Library :size="15" aria-hidden="true" />Depuis la bibliothèque</button>
      <button v-if="!readonly" type="button" class="with-icon small hide-touch" @click="fileInput.click()"><Upload :size="15" aria-hidden="true" />Ajouter</button>
    </div>
    <ul class="att-grid">
      <li v-for="a in items" :key="`a${a.id}`" class="att-tile">
        <button type="button" class="att-open" :title="a.name" @click="previewing = a">
          <AttachmentThumb :attachment="a" />
          <span class="att-caption"><span class="att-name">{{ a.name }}</span><span class="hint">{{ fileMeta(a) }}</span></span>
        </button>
        <button v-if="!readonly" type="button" class="att-remove" :title="taskId ? 'Retirer de la tâche (reste dans la bibliothèque)' : 'Retirer'" aria-label="Retirer" @click="remove(a)"><X :size="14" /></button>
      </li>
      <li v-for="(f, i) in pendingFiles" :key="`p${i}`" class="att-tile">
        <span class="att-open">
          <span class="att-thumb att-icon pending"><Upload :size="22" aria-hidden="true" /><b>À ENVOYER</b></span>
          <span class="att-caption"><span class="att-name">{{ f.name }}</span><span class="hint">{{ formatSize(f.size) }}</span></span>
        </span>
        <button type="button" class="att-remove" title="Retirer" aria-label="Retirer" @click="pendingFiles.splice(i, 1)"><X :size="14" /></button>
      </li>
      <li v-for="u in uploading" :key="`u${u.key}`" class="att-tile">
        <span class="att-open">
          <span class="att-thumb att-icon pending"><LoaderCircle :size="22" class="spin" aria-hidden="true" /><b>ENVOI…</b></span>
          <span class="att-caption"><span class="att-name">{{ u.name }}</span></span>
        </span>
      </li>
      <li v-if="!readonly" class="att-drop hide-touch">
        <UploadCloud :size="24" aria-hidden="true" />
        <span>Glisser des fichiers ici<br />ou <b>Ctrl+V</b> pour coller une capture</span>
      </li>
    </ul>
    <div v-if="!readonly" class="att-mobile-actions show-touch">
      <button type="button" @click="photoInput.click()"><Camera :size="20" aria-hidden="true" />Photo</button>
      <button type="button" @click="fileInput.click()"><FolderOpen :size="20" aria-hidden="true" />Fichier</button>
      <button type="button" @click="showPicker = true"><Library :size="20" aria-hidden="true" />Bibliothèque</button>
    </div>
    <input ref="fileInput" type="file" multiple hidden @change="onPick" />
    <input ref="photoInput" type="file" accept="image/*" capture="environment" hidden @change="onPick" />
    <AttachmentPicker v-if="showPicker" :exclude="items.map((a) => a.id)" @pick="fromLibrary" @close="showPicker = false" />
    <AttachmentPreview v-if="previewing" :attachment="previewing" @close="previewing = null" @error="emit('error', $event)" />
  </div>
</template>
