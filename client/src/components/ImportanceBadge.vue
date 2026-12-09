<script setup>
import { computed } from 'vue';
import { importanceOf } from '../priorityUi.js';

const props = defineProps({ task: { type: Object, required: true } });
const i = computed(() => importanceOf(props.task));
</script>

<template>
  <span v-if="i.key !== 'none'" class="imp-badge" :style="{ color: i.color }" :title="`Importance : ${i.label}`">
    <component :is="i.icon" :size="12" :stroke-width="2.5" aria-hidden="true" />{{ i.label }}
  </span>
</template>
