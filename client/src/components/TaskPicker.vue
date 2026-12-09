<script setup>
import { useEscape } from '../escape.js';
import { Search } from 'lucide-vue-next';
import { computed, ref } from 'vue';

/** Chooses one task (« Lier à une tâche »). Open tasks first, then the most recent. */
const props = defineProps({
  tasks: { type: Array, required: true },
  projects: { type: Array, required: true },
  exclude: { type: Array, default: () => [] },
});
const emit = defineEmits(['pick', 'close']);
useEscape(() => emit('close'));
const q = ref('');
const projectById = computed(() => Object.fromEntries(props.projects.map((p) => [p.id, p])));
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const shown = computed(() => {
  const words = fold(q.value).split(/\s+/).filter(Boolean);
  return props.tasks
    .filter((t) => !props.exclude.includes(t.id))
    .filter((t) => {
      const hay = fold(`${t.title} ${projectById.value[t.project_id]?.name ?? ''}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => Number(a.done) - Number(b.done) || (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
    .slice(0, 50);
});
</script>

<template>
  <div class="backdrop picker-backdrop" @click.self="emit('close')">
    <div class="dialog picker">
      <h2>Lier à une tâche</h2>
      <label class="search-field">
        <Search :size="16" aria-hidden="true" />
        <input v-model="q" type="search" placeholder="Titre ou projet…" aria-label="Rechercher une tâche" autofocus />
      </label>
      <ul class="picker-list">
        <li v-for="t in shown" :key="t.id">
          <button type="button" class="picker-item" :class="{ done: t.done }" @click="emit('pick', t)">
            <i class="dot" :style="{ background: projectById[t.project_id]?.color ?? '#9ca3af' }"></i>
            <span class="picker-text">
              <span class="att-name">{{ t.title }}</span>
              <span class="hint">{{ projectById[t.project_id]?.name ?? 'Sans projet' }}{{ t.done ? ' · terminée' : '' }}</span>
            </span>
          </button>
        </li>
        <li v-if="!shown.length" class="hint picker-empty">Aucune tâche.</li>
      </ul>
      <div class="actions"><span class="spacer"></span><button type="button" @click="emit('close')">Annuler</button></div>
    </div>
  </div>
</template>
