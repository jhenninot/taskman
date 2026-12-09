<script setup>
import { computed, reactive, ref } from 'vue';
import { REMINDER_CHOICES, fromLocalInput, toLocalInput } from '../dates.js';

const props = defineProps({
  task: { type: Object, required: true },
  projects: { type: Array, required: true },
  defaultReminder: { type: Number, default: 60 },
});
const emit = defineEmits(['save', 'delete', 'close']);

const isNew = !props.task.id;
const form = reactive({
  title: props.task.title ?? '',
  notes: props.task.notes ?? '',
  project_id: props.task.project_id ?? null,
  due: toLocalInput(props.task.due_at),
  reminder_minutes: props.task.id ? props.task.reminder_minutes : props.defaultReminder,
  done: props.task.done ?? false,
  stage_id: props.task.stage_id ?? null,
});
// The stage can be picked only within the task's current project; a new project starts in Todo.
const stages = computed(() => (props.task.id && form.project_id === props.task.project_id
  ? props.projects.find((p) => p.id === form.project_id)?.stages ?? [] : []));
function pickStage() {
  form.done = stages.value.find((s) => s.id === form.stage_id)?.kind === 'done';
}
const error = ref('');

function save() {
  if (!form.title.trim()) {
    error.value = 'Le titre est obligatoire.';
    return;
  }
  const due_at = fromLocalInput(form.due);
  const data = {
    title: form.title.trim(),
    notes: form.notes,
    project_id: form.project_id,
    due_at,
    reminder_minutes: due_at ? form.reminder_minutes : null,
    done: form.done,
  };
  if (stages.value.length && form.stage_id !== props.task.stage_id
    && form.done === (stages.value.find((s) => s.id === form.stage_id)?.kind === 'done')) {
    data.stage_id = form.stage_id;
  }
  emit('save', data);
}
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <form class="dialog" @submit.prevent="save">
      <h2>{{ isNew ? 'Nouvelle tâche' : 'Modifier la tâche' }}</h2>
      <label>
        Titre
        <input v-model="form.title" required autofocus maxlength="500" />
      </label>
      <label>
        Notes
        <textarea v-model="form.notes" rows="4"></textarea>
      </label>
      <label>
        Projet
        <select v-model="form.project_id">
          <option :value="null">Sans projet</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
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
  </div>
</template>
