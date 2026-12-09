<script setup>
import { computed } from 'vue';
import { priorityOf } from '../priorityUi.js';

// On cards, « Moyenne » (the default) shows no icon, so the others stand out.
const props = defineProps({ task: { type: Object, required: true }, size: { type: Number, default: 16 }, showMedium: Boolean });
const p = computed(() => priorityOf(props.task));
</script>

<template>
  <span
    v-if="showMedium || p.key !== 'medium'" class="prio-icon" :style="{ color: p.color }"
    :title="`Priorité : ${p.label}`" role="img" :aria-label="`Priorité ${p.label}`"
  >
    <component :is="p.icon" :size="size" :stroke-width="2.5" aria-hidden="true" />
  </span>
</template>
