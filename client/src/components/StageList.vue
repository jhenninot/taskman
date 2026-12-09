<script setup>
import { ChevronDown, ChevronUp, Lock, Plus, Trash2 } from 'lucide-vue-next';
import { ref } from 'vue';
import { api } from '../api.js';

const props = defineProps({ project: { type: Object, required: true } });
const emit = defineEmits(['change', 'error']);

const stages = ref(props.project.stages ?? []);
const newName = ref('');
const busy = ref(false);

async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  try {
    const result = await fn();
    stages.value = result.stages ?? result;
    emit('change', stages.value);
    return result;
  } catch (e) {
    emit('error', e.message);
  } finally {
    busy.value = false;
  }
}

async function add() {
  const name = newName.value.trim();
  if (!name) return;
  if (await run(() => api.addStage(props.project.id, name))) newName.value = '';
}

function rename(stage, event) {
  const name = event.target.value.trim();
  if (!name) { event.target.value = stage.name; return; }
  if (name !== stage.name) run(() => api.renameStage(props.project.id, stage.id, name));
}

function move(stage, delta) {
  const ids = stages.value.filter((s) => s.kind === 'middle').map((s) => s.id);
  const i = ids.indexOf(stage.id);
  const j = i + delta;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  run(() => api.reorderStages(props.project.id, ids));
}

function remove(stage) {
  const i = stages.value.findIndex((s) => s.id === stage.id);
  const previous = stages.value[i - 1]?.name;
  const msg = stage.task_count
    ? `Supprimer l'étape « ${stage.name} » ? Ses ${stage.task_count} tâche(s) iront dans « ${previous} ».`
    : `Supprimer l'étape « ${stage.name} » ?`;
  if (confirm(msg)) run(() => api.deleteStage(props.project.id, stage.id));
}

const middleIndex = (stage) => stages.value.filter((s) => s.kind === 'middle').findIndex((s) => s.id === stage.id);
const middleCount = () => stages.value.filter((s) => s.kind === 'middle').length;
</script>

<template>
  <div class="stage-list">
    <h3>Étapes du Kanban</h3>
    <ul>
      <li v-for="s in stages" :key="s.id" class="stage-row">
        <template v-if="s.kind === 'middle'">
          <input :value="s.name" maxlength="100" :aria-label="`Nom de l'étape ${s.name}`" @change="rename(s, $event)" @keydown.enter.prevent="$event.target.blur()" />
          <button type="button" class="icon" title="Monter" aria-label="Monter" :disabled="busy || middleIndex(s) === 0" @click="move(s, -1)"><ChevronUp :size="18" /></button>
          <button type="button" class="icon" title="Descendre" aria-label="Descendre" :disabled="busy || middleIndex(s) === middleCount() - 1" @click="move(s, 1)"><ChevronDown :size="18" /></button>
          <button type="button" class="icon" title="Supprimer l'étape" aria-label="Supprimer l'étape" :disabled="busy" @click="remove(s)"><Trash2 :size="18" /></button>
        </template>
        <template v-else>
          <span class="stage-fixed">{{ s.name }}</span>
          <Lock :size="16" class="muted" aria-label="Étape fixe" />
        </template>
      </li>
    </ul>
    <div class="stage-add">
      <input v-model="newName" maxlength="100" placeholder="Nouvelle étape (avant Terminé)" @keydown.enter.prevent="add" />
      <button type="button" class="with-icon" :disabled="busy || !newName.trim()" @click="add"><Plus :size="16" aria-hidden="true" />Ajouter</button>
    </div>
  </div>
</template>
