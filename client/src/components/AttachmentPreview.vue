<script setup>
import { useEscape } from '../escape.js';
import { Download, ExternalLink, X } from 'lucide-vue-next';
import { computed } from 'vue';
import { fileMeta, fileUrl, openAttachment, previewMode, previewUrl } from '../attachments.js';
import AttachmentThumb from './AttachmentThumb.vue';

/** Full-screen preview of one attachment (from the task editor). */
const props = defineProps({ attachment: { type: Object, required: true } });
const emit = defineEmits(['close', 'error']);
useEscape(() => emit('close'));
const mode = computed(() => previewMode(props.attachment));

async function open(download) {
  try {
    await openAttachment(props.attachment, { download });
  } catch (e) {
    emit('error', e.message);
  }
}
</script>

<template>
  <div class="backdrop preview-backdrop" @click.self="emit('close')">
    <div class="preview" role="dialog" :aria-label="attachment.name">
      <header class="preview-head">
        <strong class="preview-name" :title="attachment.name">{{ attachment.name }}</strong>
        <span class="hint hide-mobile">{{ fileMeta(attachment) }}</span>
        <span class="spacer"></span>
        <button type="button" class="icon" title="Ouvrir" aria-label="Ouvrir" @click="open(false)"><ExternalLink :size="18" /></button>
        <button type="button" class="icon" title="Télécharger" aria-label="Télécharger" @click="open(true)"><Download :size="18" /></button>
        <button type="button" class="icon" title="Fermer" aria-label="Fermer" @click="emit('close')"><X :size="20" /></button>
      </header>
      <div class="preview-body">
        <img v-if="mode === 'image'" :src="fileUrl(attachment)" :alt="attachment.name" />
        <iframe v-else-if="mode === 'frame'" :src="previewUrl(attachment)" :title="attachment.name"></iframe>
        <div v-else class="preview-none">
          <AttachmentThumb :attachment="attachment" :icon-size="48" />
          <p class="hint">Aperçu non disponible pour ce type de fichier.</p>
          <button type="button" class="primary with-icon" @click="open(false)"><ExternalLink :size="16" aria-hidden="true" />Ouvrir</button>
        </div>
      </div>
    </div>
  </div>
</template>
