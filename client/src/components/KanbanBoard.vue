<script setup>
import PriorityIcon from './PriorityIcon.vue';
import ImportanceBadge from './ImportanceBadge.vue';
import { Bell, Clock, Paperclip } from 'lucide-vue-next';
import { isUrgent } from '../priority.js';
import { fileDrag } from '../attachments.js';
import Sortable from 'sortablejs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatDue, formatHour, isLate } from '../dates.js';
import { notesPreview } from '../links.js';
import TaskLink from './TaskLink.vue';
import { beginExternal, drag, finish, track } from '../taskDrag.js';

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

const overdue = (t) => !t.done && isLate(t.due_at);

/** Position between the neighbours at `index` once the dragged task is taken out of the list. */
function positionAt(list, index) {
  const prev = list[index - 1];
  const next = list[index];
  if (prev && next) return (prev.position + next.position) / 2;
  if (prev) return prev.position + 1;
  if (next) return next.position - 1;
  return 1;
}

// While SortableJS drags a card, follow the pointer so it can also be dropped on another project.
const followPointer = (e) => track(e.clientX, e.clientY);
const followTouch = (e) => { if (e.touches[0]) track(e.touches[0].clientX, e.touches[0].clientY); };

function onStart(evt) {
  dragging.value = true;
  navigator.vibrate?.(15);
  beginExternal(props.tasks.find((t) => t.id === Number(evt.item.dataset.id)));
  window.addEventListener('pointermove', followPointer);
  window.addEventListener('touchmove', followTouch);
}

function stopFollowing() {
  window.removeEventListener('pointermove', followPointer);
  window.removeEventListener('touchmove', followTouch);
}

function onEnd(evt) {
  dragging.value = false;
  stopFollowing();
  const taskId = Number(evt.item.dataset.id);
  if (drag.over) {
    // Dropped on a project of the menu or of the bottom bar: undo SortableJS's DOM move, the task leaves the board.
    evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex] ?? null);
    finish();
    // SortableJS swallows the next click after a fallback drag; released outside the board, that click
    // never comes and the next real click (on the menu…) would be lost. Feed it a harmless one.
    setTimeout(() => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })), 0);
    return;
  }
  finish({ drop: false });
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
    onStart,
    onEnd,
  }));
}

onMounted(mount);
watch(() => props.stages.map((s) => s.id).join(), () => nextTick(mount));
onBeforeUnmount(() => { stopFollowing(); sortables.forEach((s) => s.destroy()); });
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
          v-for="t in byStage[s.id]" :key="t.id" class="kcard" :class="{ done: t.done, urgent: isUrgent(t), 'file-hot': fileDrag.over === t.id }" :data-id="t.id" :data-file-task="t.id"
          tabindex="0" @click="emit('open', t)" @keydown.enter="emit('open', t)"
        >
          <span class="task-title"><PriorityIcon :task="t" />{{ t.title }}</span>
          <span v-if="t.due_at || t.notes || t.link || t.attachment_count || t.importance !== 'none'" class="meta">
            <ImportanceBadge :task="t" />
            <TaskLink :href="t.link" />
            <span v-if="t.attachment_count" class="attach-count" :title="`${t.attachment_count} pièce(s) jointe(s)`"><Paperclip :size="13" aria-hidden="true" />{{ t.attachment_count }}</span>
            <span v-if="t.due_at" class="due" :class="{ late: overdue(t) }">
              <Clock :size="14" aria-hidden="true" />{{ formatDue(t.due_at) }}
              <template v-if="t.reminder_hour != null && !t.done"><Bell :size="14" aria-label="Rappel" />{{ formatHour(t.reminder_hour) }}</template>
            </span>
            <span v-if="t.notes" class="notes">{{ notesPreview(t.notes) }}</span>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
