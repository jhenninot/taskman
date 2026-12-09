<script setup>
import { useEscape } from '../escape.js';
import { Check, Search } from 'lucide-vue-next';
import { onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import { KINDS, fileMeta } from '../attachments.js';
import AttachmentThumb from './AttachmentThumb.vue';

/** « Depuis la bibliothèque » : pick files already in the library. */
const props = defineProps({ exclude: { type: Array, default: () => [] } });
const emit = defineEmits(['pick', 'close']);
useEscape(() => emit('close'));

const q = ref('');
const kind = ref('');
const items = ref([]);
const loading = ref(true);
const selected = ref(new Map());

let timer = null;
async function load() {
  loading.value = true;
  const filters = {};
  if (q.value.trim()) filters.q = q.value.trim();
  if (kind.value) filters.kind = kind.value;
  items.value = (await api.attachments(filters).catch(() => [])).filter((a) => !props.exclude.includes(a.id));
  loading.value = false;
}
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 250); });
watch(kind, load);
onMounted(load);

function toggle(a) {
  const next = new Map(selected.value);
  if (next.has(a.id)) next.delete(a.id);
  else next.set(a.id, a);
  selected.value = next;
}
</script>

<template>
  <div class="backdrop picker-backdrop" @click.self="emit('close')">
    <div class="dialog picker">
      <h2>Joindre depuis la bibliothèque</h2>
      <label class="search-field">
        <Search :size="16" aria-hidden="true" />
        <input v-model="q" type="search" placeholder="Nom du fichier ou de la tâche…" aria-label="Rechercher" />
      </label>
      <div class="fchips">
        <button type="button" class="fchip" :class="{ on: !kind }" @click="kind = ''">Tout</button>
        <button v-for="k in KINDS" :key="k.key" type="button" class="fchip" :class="{ on: kind === k.key }" @click="kind = k.key">{{ k.label }}</button>
      </div>
      <ul class="picker-list">
        <li v-for="a in items" :key="a.id">
          <button type="button" class="picker-item" :class="{ on: selected.has(a.id) }" :aria-pressed="selected.has(a.id)" @click="toggle(a)">
            <span class="picker-thumb"><AttachmentThumb :attachment="a" :icon-size="18" /></span>
            <span class="picker-text">
              <span class="att-name">{{ a.name }}</span>
              <span class="hint">{{ fileMeta(a) }}<template v-if="a.tasks.length"> · {{ a.tasks.map((t) => t.title).join(', ') }}</template></span>
            </span>
            <Check v-if="selected.has(a.id)" :size="18" class="picker-check" aria-hidden="true" />
          </button>
        </li>
        <li v-if="!loading && !items.length" class="hint picker-empty">Aucun fichier.</li>
      </ul>
      <div class="actions">
        <span class="spacer"></span>
        <button type="button" @click="emit('close')">Annuler</button>
        <button type="button" class="primary" :disabled="!selected.size" @click="emit('pick', [...selected.values()])">
          Joindre{{ selected.size ? ` (${selected.size})` : '' }}
        </button>
      </div>
    </div>
  </div>
</template>
