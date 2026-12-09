<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Image from '@tiptap/extension-image';
import {
  Bold, Italic, Underline, Strikethrough, Heading2, Heading3, List, ListOrdered, Quote, Code, Link2, Unlink,
} from 'lucide-vue-next';

const props = defineProps({ modelValue: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);

const editor = useEditor({
  content: props.modelValue,
  extensions: [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' } },
    }),
    Placeholder.configure({ placeholder: 'Ajouter des notes…' }),
    // Pictures kept from an email body (attachments of the task); the server drops any other source.
    Image.configure({ inline: true, allowBase64: false }),
  ],
  onUpdate: ({ editor: e }) => emit('update:modelValue', e.isEmpty ? '' : e.getHTML()),
});
watch(() => props.modelValue, (v) => {
  const e = editor.value;
  if (e && v !== (e.isEmpty ? '' : e.getHTML())) e.commands.setContent(v, { emitUpdate: false });
});
onBeforeUnmount(() => editor.value?.destroy());

// Link entry happens inline under the toolbar rather than in a browser prompt (blocked in PWAs on iOS).
const linkOpen = ref(false);
const linkUrl = ref('');
function openLink() {
  linkUrl.value = editor.value.getAttributes('link').href ?? '';
  linkOpen.value = true;
}
function applyLink() {
  const href = linkUrl.value.trim();
  const chain = editor.value.chain().focus().extendMarkRange('link');
  if (!href) chain.unsetLink().run();
  else chain.setLink({ href: /^[a-z]+:/i.test(href) ? href : `https://${href}` }).run();
  linkOpen.value = false;
}

const buttons = [
  { icon: Bold, label: 'Gras', run: (c) => c.toggleBold(), active: 'bold' },
  { icon: Italic, label: 'Italique', run: (c) => c.toggleItalic(), active: 'italic' },
  { icon: Underline, label: 'Souligné', run: (c) => c.toggleUnderline(), active: 'underline' },
  { icon: Strikethrough, label: 'Barré', run: (c) => c.toggleStrike(), active: 'strike' },
  'sep',
  { icon: Heading2, label: 'Titre', run: (c) => c.toggleHeading({ level: 2 }), active: ['heading', { level: 2 }] },
  { icon: Heading3, label: 'Sous-titre', run: (c) => c.toggleHeading({ level: 3 }), active: ['heading', { level: 3 }] },
  'sep',
  { icon: List, label: 'Liste à puces', run: (c) => c.toggleBulletList(), active: 'bulletList' },
  { icon: ListOrdered, label: 'Liste numérotée', run: (c) => c.toggleOrderedList(), active: 'orderedList' },
  { icon: Quote, label: 'Citation', run: (c) => c.toggleBlockquote(), active: 'blockquote' },
  { icon: Code, label: 'Code', run: (c) => c.toggleCode(), active: 'code' },
];
const isActive = (a) => editor.value?.isActive(...[a].flat());
</script>

<template>
  <div class="rte" :class="{ focused: editor?.isFocused }">
    <div v-if="editor" class="rte-bar" role="toolbar" aria-label="Mise en forme">
      <template v-for="(b, i) in buttons" :key="i">
        <span v-if="b === 'sep'" class="rte-sep"></span>
        <button
          v-else type="button" class="icon" :title="b.label" :aria-label="b.label" :aria-pressed="isActive(b.active)"
          @mousedown.prevent @click="b.run(editor.chain().focus()).run()"
        >
          <component :is="b.icon" :size="17" />
        </button>
      </template>
      <span class="rte-sep"></span>
      <button type="button" class="icon" title="Lien" aria-label="Lien" :aria-pressed="isActive('link')" @mousedown.prevent @click="openLink">
        <Link2 :size="17" />
      </button>
      <button v-if="isActive('link')" type="button" class="icon" title="Retirer le lien" aria-label="Retirer le lien" @click="editor.chain().focus().unsetLink().run()">
        <Unlink :size="17" />
      </button>
    </div>
    <div v-if="linkOpen" class="rte-link">
      <input v-model="linkUrl" type="text" inputmode="url" placeholder="https://…" aria-label="Adresse du lien" @keydown.enter.prevent="applyLink" @keydown.esc.prevent="linkOpen = false" />
      <button type="button" class="primary" @click="applyLink">OK</button>
    </div>
    <EditorContent :editor="editor" class="rte-body rich" />
  </div>
</template>
