<script setup>
// Body of a task card in the lists (title, stage, importance, due date, attachments, link, project).
import { Bell, Clock, Paperclip } from 'lucide-vue-next';
import { computed } from 'vue';
import { stageOf } from '../dashboard.js';
import { formatDue } from '../dates.js';
import { notesPreview } from '../links.js';
import ImportanceBadge from './ImportanceBadge.vue';
import PriorityIcon from './PriorityIcon.vue';
import StagePill from './StagePill.vue';
import TaskLink from './TaskLink.vue';

const props = defineProps({
  task: { type: Object, required: true },
  projectById: { type: Object, default: () => ({}) },
  clientById: { type: Object, default: () => ({}) },
  showProject: { type: Boolean, default: true },
  showNotes: { type: Boolean, default: false },
});
const emit = defineEmits(['open']);

const layout = localStorage.getItem('taskman.cardLayout') ?? 'B';
const t = computed(() => props.task);
const project = computed(() => props.projectById[t.value.project_id] ?? null);
const client = computed(() => props.clientById[project.value?.client_id] ?? null);
const stage = computed(() => stageOf(t.value, project.value));
const late = computed(() => !t.value.done && t.value.due_at && new Date(t.value.due_at) < new Date());
const notes = computed(() => (props.showNotes && t.value.notes ? notesPreview(t.value.notes) : ''));
const context = computed(() => props.showProject && project.value);
</script>

<template>
  <div class="task-body" :class="`lay-${layout}`" role="button" tabindex="0" @click="emit('open', task)" @keydown.enter.self="emit('open', task)">
    <span class="task-title"><PriorityIcon :task="task" />{{ task.title }}</span>

    <!-- A : tout sur une ligne, l'étape à côté du projet -->
    <span v-if="layout === 'A'" class="meta">
      <ImportanceBadge :task="task" />
      <span v-if="task.due_at" class="due" :class="{ late }">
        <Clock :size="14" aria-hidden="true" />{{ formatDue(task.due_at) }}
        <Bell v-if="task.reminder_minutes !== null && !task.done" :size="14" aria-label="Rappel actif" />
      </span>
      <span v-if="task.attachment_count" class="attach-count" :title="`${task.attachment_count} pièce(s) jointe(s)`"><Paperclip :size="13" aria-hidden="true" />{{ task.attachment_count }}</span>
      <TaskLink :href="task.link" />
      <span v-if="context" class="project">
        <i class="dot" :style="{ background: project.color }"></i><template v-if="client">{{ client.name }} · </template>{{ project.name }}
      </span>
      <StagePill v-if="stage" :stage="stage" />
      <span v-if="notes" class="notes">{{ notes }}</span>
    </span>

    <!-- B : ligne « où en est la tâche », puis ligne « à quoi elle appartient » -->
    <template v-else-if="layout === 'B'">
      <span v-if="stage || task.due_at || task.importance !== 'none' || task.attachment_count" class="meta">
        <StagePill v-if="stage" :stage="stage" />
        <ImportanceBadge :task="task" />
        <span v-if="task.due_at" class="due" :class="{ late }">
          <Clock :size="14" aria-hidden="true" />{{ formatDue(task.due_at) }}
          <Bell v-if="task.reminder_minutes !== null && !task.done" :size="14" aria-label="Rappel actif" />
        </span>
        <span v-if="task.attachment_count" class="attach-count" :title="`${task.attachment_count} pièce(s) jointe(s)`"><Paperclip :size="13" aria-hidden="true" />{{ task.attachment_count }}</span>
      </span>
      <span v-if="context || notes || task.link" class="meta context">
        <span v-if="context" class="project">
          <i class="dot" :style="{ background: project.color }"></i><template v-if="client">{{ client.name }} · </template>{{ project.name }}
        </span>
        <span v-if="notes" class="notes">{{ notes }}</span>
        <TaskLink class="push" :href="task.link" />
      </span>
    </template>

    <!-- C : étape et avancement dans le coin, le reste en dessous du titre -->
    <template v-else>
      <StagePill v-if="stage" class="corner" :stage="stage" steps />
      <span v-if="task.due_at || task.importance !== 'none' || task.attachment_count" class="meta">
        <ImportanceBadge :task="task" />
        <span v-if="task.due_at" class="due" :class="{ late }">
          <Clock :size="14" aria-hidden="true" />{{ formatDue(task.due_at) }}
          <Bell v-if="task.reminder_minutes !== null && !task.done" :size="14" aria-label="Rappel actif" />
        </span>
        <span v-if="task.attachment_count" class="attach-count" :title="`${task.attachment_count} pièce(s) jointe(s)`"><Paperclip :size="13" aria-hidden="true" />{{ task.attachment_count }}</span>
      </span>
      <span v-if="context || notes || task.link" class="meta context">
        <span v-if="context" class="project">
          <i class="dot" :style="{ background: project.color }"></i><template v-if="client">{{ client.name }} · </template>{{ project.name }}
        </span>
        <span v-if="notes" class="notes">{{ notes }}</span>
        <TaskLink class="push" :href="task.link" />
      </span>
    </template>
  </div>
</template>
