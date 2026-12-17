<script setup>
import { computed } from 'vue';
import { drag, dropClass } from '../taskDrag.js';
import { dueOnDay } from '../dates.js';

const props = defineProps({
  projects: { type: Array, required: true },
  projectById: { type: Object, required: true },
});

const target = computed(() => (drag.over ? props.projectById[drag.over] : null));
// Keep the ghost and its label on screen; over the calendar column (right edge) it goes left of the pointer.
const left = computed(() => (drag.x > window.innerWidth - 360
  ? Math.max(0, drag.x - 304)
  : Math.max(0, Math.min(drag.x + 14, window.innerWidth - 300))));
// Near the bottom (the mobile bar, under the finger) the ghost goes above the pointer.
const top = computed(() => (drag.y > window.innerHeight - 200 ? drag.y - 110 : drag.y + 10));
const stageLabel = computed(() => (drag.task?.done ? 'Terminé' : 'Todo'));
// Over a calendar day: the new due date (same time, 09:00 without one).
const dayFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const hourFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = computed(() => {
  if (!drag.overDay) return '';
  const due = new Date(dueOnDay(drag.task?.due_at, drag.overDay));
  return `${dayFormat.format(due)} · ${hourFormat.format(due)}`;
});
</script>

<template>
  <template v-if="drag.task">
    <div
      v-if="!drag.external" class="drag-ghost" aria-hidden="true"
      :style="{ transform: `translate(${left}px, ${top}px) rotate(-2deg)` }"
    >
      <span class="drag-ghost-title">{{ drag.task.title }}</span>
    </div>
    <div
      v-if="target" class="drag-arrival" aria-hidden="true"
      :style="{ transform: `translate(${left}px, ${top - 40}px)` }"
    >→ {{ target.name }} · {{ stageLabel }}</div>
    <div
      v-else-if="dayLabel" class="drag-arrival" aria-hidden="true"
      :style="{ transform: `translate(${left}px, ${top - 40}px)` }"
    >→ {{ dayLabel }}</div>
    <!-- Mobile: the menu is hidden, so the projects come up at the bottom while dragging. -->
    <div class="drop-dock" role="presentation">
      <span class="drop-dock-title">Déposer dans un projet</span>
      <div class="drop-dock-chips">
        <span
          v-for="p in projects" :key="p.id" class="drop-chip" :class="dropClass(p.id) ?? 'current'"
          :data-drop-project="p.id"
        ><i class="dot" :style="{ background: p.color }"></i>{{ p.name }}</span>
      </div>
    </div>
  </template>
</template>
