<script setup>
import { computed } from 'vue';
import { fileLook, thumbUrl } from '../attachments.js';

const props = defineProps({ attachment: { type: Object, required: true }, iconSize: { type: Number, default: 26 } });
const look = computed(() => fileLook(props.attachment));
</script>

<template>
  <img v-if="attachment.has_thumb" class="att-thumb" :src="thumbUrl(attachment)" alt="" loading="lazy" draggable="false" />
  <span v-else class="att-thumb att-icon" :style="{ background: look.bg, color: look.fg }">
    <component :is="look.icon" :size="iconSize" aria-hidden="true" />
    <b>{{ look.label }}</b>
  </span>
</template>
