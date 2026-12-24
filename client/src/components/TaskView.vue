<script setup>
import { Bell, CircleCheck, Clock, Pencil, RotateCcw } from 'lucide-vue-next';
import { computed, onMounted } from 'vue';
import { fileDrag } from '../attachments.js';
import { stageOf } from '../dashboard.js';
import { formatDue, formatHour, isLate } from '../dates.js';
import { notesWithLinks } from '../links.js';
import { priorityOf } from '../priorityUi.js';
import { useTaskDialog } from '../taskDialog.js';
import ImportanceBadge from './ImportanceBadge.vue';
import StagePill from './StagePill.vue';
import TaskAttachments from './TaskAttachments.vue';
import TaskLink from './TaskLink.vue';
import WindowButtons from './WindowButtons.vue';

/** Reading mode of the task window: links can be clicked, « Modifier » switches to the editor. */
const props = defineProps({
  task: { type: Object, required: true },
  projectById: { type: Object, default: () => ({}) },
  clientById: { type: Object, default: () => ({}) },
});
const emit = defineEmits(['edit', 'toggle', 'close', 'error']);
const { dialog, full, size, canResize, dialogStyle, toggleFull, resetSize } = useTaskDialog();
onMounted(() => dialog.value.focus({ preventScroll: true }));

const project = computed(() => props.projectById[props.task.project_id] ?? null);
const client = computed(() => props.clientById[project.value?.client_id] ?? null);
const stage = computed(() => stageOf(props.task, project.value));
const priority = computed(() => priorityOf(props.task));
const late = computed(() => !props.task.done && isLate(props.task.due_at));
// The server sanitizes the notes when they are saved: their HTML can be shown as is.
const notes = computed(() => notesWithLinks(props.task.notes));
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <article
      ref="dialog" class="dialog task-dialog task-view" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="task-view-title"
      :class="{ full, urgent: task.priority === 'urgent', sized: Boolean(size) && !full, dropping: fileDrag.over === task.id }"
      :style="dialogStyle" :data-file-task="task.id"
    >
      <div class="dialog-head">
        <button type="button" class="primary with-icon" @click="emit('edit')"><Pencil :size="16" aria-hidden="true" />Modifier</button>
        <button type="button" class="with-icon" @click="emit('toggle')">
          <RotateCcw v-if="task.done" :size="16" aria-hidden="true" /><CircleCheck v-else :size="16" aria-hidden="true" />{{ task.done ? 'Rouvrir' : 'Terminer' }}
        </button>
        <span class="spacer"></span>
        <WindowButtons :can-resize="canResize" :full="full" :resized="Boolean(size)" @reset="resetSize" @toggle-full="toggleFull" @close="emit('close')" />
      </div>
      <h2 id="task-view-title" class="view-title" :class="{ done: task.done }">{{ task.title }}</h2>
      <div class="meta view-meta">
        <span class="view-priority" :style="{ color: priority.color }" :title="`Priorité : ${priority.label}`">
          <component :is="priority.icon" :size="15" :stroke-width="2.5" aria-hidden="true" />{{ priority.short }}
        </span>
        <ImportanceBadge :task="task" />
        <StagePill v-if="stage" :stage="stage" steps />
        <span v-if="task.due_at" class="due" :class="{ late }">
          <Clock :size="14" aria-hidden="true" />{{ formatDue(task.due_at) }}
          <template v-if="task.reminder_hour != null && !task.done"><Bell :size="14" aria-label="Rappel" />{{ formatHour(task.reminder_hour) }}</template>
        </span>
        <span v-if="project" class="project">
          <i class="dot" :style="{ background: project.color }"></i><template v-if="client">{{ client.name }} · </template>{{ project.name }}
        </span>
        <TaskLink :href="task.link ?? ''" />
      </div>
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-if="notes" class="rich view-notes" v-html="notes"></div>
      <p v-else class="hint">Pas de notes.</p>
      <TaskAttachments :key="task.attachment_count ?? 0" :task-id="task.id" readonly @error="emit('error', $event)" />
    </article>
  </div>
</template>
