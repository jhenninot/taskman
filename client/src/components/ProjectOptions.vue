<script setup>
import { computed } from 'vue';
import { groupByClient } from '../clients.js';

/**
 * <option>s of a project <select>, grouped by client: one <optgroup> per client (by name, archived
 * clients after), then « Sans client ». Without any client the list stays flat.
 */
const props = defineProps({
  projects: { type: Array, required: true },
  clients: { type: Array, default: () => [] },
});
const groups = computed(() => (props.clients.length ? groupByClient(props.projects, props.clients) : null));
const label = (c) => (c ? `${c.name}${c.archived ? ' (archivé)' : ''}` : 'Sans client');
</script>

<template>
  <template v-if="groups">
    <optgroup v-for="g in groups" :key="g.client?.id ?? 'none'" :label="label(g.client)">
      <option v-for="p in g.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
    </optgroup>
  </template>
  <option v-for="p in projects" v-else :key="p.id" :value="p.id">{{ p.name }}</option>
</template>
