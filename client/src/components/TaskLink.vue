<script setup>
import { ExternalLink } from 'lucide-vue-next';
import { computed } from 'vue';
import { linkLabel } from '../links.js';

const props = defineProps({ href: { type: String, default: '' } });
const label = computed(() => linkLabel(props.href));
</script>

<template>
  <a
    v-if="href" class="tlink" :href="href" target="_blank" rel="noopener noreferrer" :title="href"
    @click.stop @keydown.enter.stop
  ><ExternalLink :size="13" aria-hidden="true" /><span>{{ label }}</span></a>
</template>
