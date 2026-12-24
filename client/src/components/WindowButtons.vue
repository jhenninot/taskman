<script setup>
import { Maximize2, Minimize2, RotateCcw, X } from 'lucide-vue-next';

/** Buttons at the top right of the task window: default size, full screen, close. */
defineProps({
  canResize: Boolean,
  full: Boolean,
  resized: Boolean,
  closeLabel: { type: String, default: 'Fermer' },
});
const emit = defineEmits(['reset', 'toggle-full', 'close']);
</script>

<template>
  <button v-if="canResize && (resized || full)" type="button" class="icon" title="Taille par défaut" aria-label="Taille par défaut" @click="emit('reset')">
    <RotateCcw :size="16" />
  </button>
  <button v-if="canResize" type="button" class="icon" :title="full ? 'Réduire' : 'Plein écran'" :aria-label="full ? 'Réduire' : 'Plein écran'" @click="emit('toggle-full')">
    <Minimize2 v-if="full" :size="17" /><Maximize2 v-else :size="17" />
  </button>
  <button type="button" class="icon" :title="closeLabel" :aria-label="closeLabel" @click="emit('close')">
    <X :size="19" />
  </button>
</template>
