<script setup>
import { Ban, Check } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { groupByClient } from '../clients.js';

const props = defineProps({
  title: { type: String, default: '' },
  current: { type: Number, default: null }, // current project id, null = Sans projet
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
});
const emit = defineEmits(['pick', 'close']);

const onKey = (e) => { if (e.key === 'Escape') emit('close'); };
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));

const groups = computed(() => (props.clients.length
  ? groupByClient(props.projects, props.clients)
  : [{ client: undefined, projects: props.projects }]));
</script>

<template>
  <div class="backdrop move-backdrop" @click.self="emit('close')">
    <div class="dialog move-sheet" role="dialog" aria-label="Déplacer vers un projet">
      <span class="grab" aria-hidden="true"></span>
      <h2>Déplacer <span v-if="title" class="move-title">« {{ title }} »</span> vers</h2>
      <div class="move-list">
        <template v-for="g in groups" :key="g.client === undefined ? 'flat' : (g.client?.id ?? 'none')">
          <h3 v-if="g.client !== undefined" class="move-group">
            <i v-if="g.client" class="dot" :style="{ background: g.client.color }"></i>{{ g.client?.name ?? 'Sans client' }}
          </h3>
          <button
            v-for="p in g.projects" :key="p.id" type="button" class="move-row" :disabled="p.id === current"
            @click="emit('pick', p.id)"
          >
            <i class="dot" :style="{ background: p.color }"></i><span>{{ p.name }}</span>
            <Check v-if="p.id === current" :size="16" aria-label="Projet actuel" />
          </button>
        </template>
        <button type="button" class="move-row none" :disabled="current === null" @click="emit('pick', null)">
          <Ban :size="15" aria-hidden="true" /><span>Sans projet</span>
          <Check v-if="current === null" :size="16" aria-label="Actuel" />
        </button>
      </div>
      <div class="actions"><span class="spacer"></span><button type="button" @click="emit('close')">Fermer</button></div>
    </div>
  </div>
</template>
