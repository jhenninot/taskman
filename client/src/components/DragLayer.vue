<script setup>
import { computed } from 'vue';
import { drag, dropClass } from '../taskDrag.js';

const props = defineProps({
  projects: { type: Array, required: true },
  projectById: { type: Object, required: true },
});

const target = computed(() => (drag.over ? props.projectById[drag.over] : null));
// Keep the ghost and its label on screen near the right edge.
const left = computed(() => Math.max(0, Math.min(drag.x + 14, window.innerWidth - 300)));
// Near the bottom (the mobile bar, under the finger) the ghost goes above the pointer.
const top = computed(() => (drag.y > window.innerHeight - 200 ? drag.y - 110 : drag.y + 10));
const stageLabel = computed(() => (drag.task?.done ? 'Terminé' : 'Todo'));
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
