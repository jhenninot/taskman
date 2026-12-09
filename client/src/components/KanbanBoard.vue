<script setup>
import { Bell, Clock } from 'lucide-vue-next';
import Sortable from 'sortablejs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatDue } from '../dates.js';
import { notesPreview } from '../links.js';
import TaskLink from './TaskLink.vue';

const props = defineProps({
  stages: { type: Array, required: true },
  tasks: { type: Array, required: true },
});
const emit = defineEmits(['move', 'open']);

const board = ref(null);
const lists = ref({});
const dragging = ref(false);
let sortables = [];

const byStage = computed(() => {
  const map = Object.fromEntries(props.stages.map((s) => [s.id, []]));
  for (const t of props.tasks) map[t.stage_id]?.push(t);
  for (const list of Object.values(map)) list.sort((a, b) => a.position - b.position || a.id - b.id);
  return map;
});

const overdue = (t) => !t.done && t.due_at && new Date(t.due_at) < new Date();

/** Position between the neighbours at `index` once the dragged task is taken out of the list. */
function positionAt(list, index) {
  const prev = list[index - 1];
  const next = list[index];
  if (prev && next) return (prev.position + next.position) / 2;
  if (prev) return prev.position + 1;
  if (next) return next.position - 1;
  return 1;
}

function onEnd(evt) {
  dragging.value = false;
  const taskId = Number(evt.item.dataset.id);
  const fromStage = Number(evt.from.dataset.stage);
  const toStage = Number(evt.to.dataset.stage);
  if (fromStage === toStage && evt.oldIndex === evt.newIndex) return;
  // Put the DOM back where Vue expects it; the data update re-renders the card in its new place.
  evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex] ?? null);
  const target = byStage.value[toStage].filter((t) => t.id !== taskId);
  emit('move', { taskId, stageId: toStage, position: positionAt(target, evt.newIndex) });
}

function mount() {
  sortables.forEach((s) => s.destroy());
  sortables = Object.values(lists.value).filter(Boolean).map((el) => Sortable.create(el, {
    group: 'kanban',
    animation: 150,
    delay: 250, // long press on touch screens, so a swipe still scrolls the board
    delayOnTouchOnly: true,
    ghostClass: 'card-ghost',
    chosenClass: 'card-chosen',
    filter: '.tlink', // the link opens the ticket instead of starting a drag
    preventOnFilter: false,
    forceFallback: true, // same behaviour with mouse and touch, and auto-scroll works on mobile
    fallbackOnBody: true,
    scroll: true,
    bubbleScroll: true,
    scrollSensitivity: 60,
    onStart: () => { dragging.value = true; navigator.vibrate?.(15); },
    onEnd,
  }));
}

onMounted(mount);
watch(() => props.stages.map((s) => s.id).join(), () => nextTick(mount));
onBeforeUnmount(() => sortables.forEach((s) => s.destroy()));
</script>

<template>
  <div ref="board" class="board" :class="{ dragging }">
    <section v-for="s in stages" :key="s.id" class="column" :class="`column-${s.kind}`">
      <header class="column-head">
        <span>{{ s.name }}</span>
        <span class="badge">{{ byStage[s.id].length }}</span>
      </header>
      <ul :ref="(el) => { lists[s.id] = el; }" class="cards" :data-stage="s.id">
        <li
          v-for="t in byStage[s.id]" :key="t.id" class="kcard" :class="{ done: t.done }" :data-id="t.id"
          tabindex="0" @click="emit('open', t)" @keydown.enter="emit('open', t)"
        >
          <span class="task-title">{{ t.title }}</span>
          <span v-if="t.due_at || t.notes || t.link" class="meta">
            <TaskLink :href="t.link" />
            <span v-if="t.due_at" class="due" :class="{ late: overdue(t) }">
              <Clock :size="14" aria-hidden="true" />{{ formatDue(t.due_at) }}
              <Bell v-if="t.reminder_minutes !== null && !t.done" :size="14" aria-label="Rappel actif" />
            </span>
            <span v-if="t.notes" class="notes">{{ notesPreview(t.notes) }}</span>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
