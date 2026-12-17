<script setup>
// Body of a task card in the lists (title, stage, importance, due date, attachments, link, project).
import { Bell, Clock, Paperclip } from 'lucide-vue-next';
import { computed } from 'vue';
import { stageOf } from '../dashboard.js';
import { formatDue, formatHour, isLate } from '../dates.js';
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

const t = computed(() => props.task);
const project = computed(() => props.projectById[t.value.project_id] ?? null);
const client = computed(() => props.clientById[project.value?.client_id] ?? null);
const stage = computed(() => stageOf(t.value, project.value));
const late = computed(() => !t.value.done && isLate(t.value.due_at));
const notes = computed(() => (props.showNotes && t.value.notes ? notesPreview(t.value.notes) : ''));
const context = computed(() => props.showProject && project.value);
// The Jira link sits at the end of the project line, or of the state line when there is no project line.
const contextLine = computed(() => Boolean(context.value || notes.value));
</script>

<template>
  <div class="task-body" role="button" tabindex="0" @click="emit('open', task)" @keydown.enter.self="emit('open', task)">
    <!-- Étape et avancement dans le coin (au-dessus du titre sur mobile), puis état, puis contexte. -->
    <span class="task-head">
      <span class="task-title"><PriorityIcon :task="task" />{{ task.title }}</span>
      <StagePill v-if="stage" :stage="stage" steps />
    </span>
    <span v-if="task.due_at || task.importance !== 'none' || task.attachment_count || (task.link && !contextLine)" class="meta">
      <ImportanceBadge :task="task" />
      <span v-if="task.due_at" class="due" :class="{ late }">
        <Clock :size="14" aria-hidden="true" />{{ formatDue(task.due_at) }}
        <template v-if="task.reminder_hour != null && !task.done"><Bell :size="14" aria-label="Rappel" />{{ formatHour(task.reminder_hour) }}</template>
      </span>
      <span v-if="task.attachment_count" class="attach-count" :title="`${task.attachment_count} pièce(s) jointe(s)`"><Paperclip :size="13" aria-hidden="true" />{{ task.attachment_count }}</span>
      <TaskLink v-if="!contextLine" class="push" :href="task.link" />
    </span>
    <span v-if="contextLine" class="meta context">
      <span v-if="context" class="project">
        <i class="dot" :style="{ background: project.color }"></i><template v-if="client">{{ client.name }} · </template>{{ project.name }}
      </span>
      <span v-if="notes" class="notes">{{ notes }}</span>
      <TaskLink class="push" :href="task.link" />
    </span>
  </div>
</template>
