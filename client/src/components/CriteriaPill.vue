<script setup>
import { ChevronDown, CircleDashed } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref } from 'vue';

/** A pill in the task window header that opens a menu of choices (priority or importance). */
const props = defineProps({
  modelValue: { type: String, required: true },
  options: { type: Array, required: true },
  title: { type: String, required: true },
  emptyKey: { type: String, default: null }, // the choice shown as a dashed « empty » pill
});
const emit = defineEmits(['update:modelValue']);
const open = ref(false);
const root = ref(null);
const current = computed(() => props.options.find((o) => o.key === props.modelValue) ?? props.options[0]);
const empty = computed(() => current.value.key === props.emptyKey);

function pick(key) {
  emit('update:modelValue', key);
  open.value = false;
}
const onOutside = (e) => { if (!root.value?.contains(e.target)) open.value = false; };
function toggle() {
  open.value = !open.value;
  if (open.value) setTimeout(() => document.addEventListener('pointerdown', onOutside, { once: false }));
  else document.removeEventListener('pointerdown', onOutside);
}
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside));
</script>

<template>
  <span ref="root" class="pill-menu" @keydown.esc.stop="open = false">
    <button
      type="button" class="crit-pill" :class="{ ghost: empty }" :aria-expanded="open" aria-haspopup="listbox"
      :title="`${title} : ${current.label}`" :style="empty ? {} : { color: current.color, borderColor: current.color, background: `${current.color}14` }"
      @click="toggle"
    >
      <component :is="current.icon ?? CircleDashed" :size="15" :stroke-width="2.5" aria-hidden="true" />{{ current.short }}<ChevronDown :size="14" aria-hidden="true" />
    </button>
    <ul v-if="open" class="crit-menu" role="listbox" :aria-label="title">
      <li class="crit-menu-title" aria-hidden="true">{{ title }}</li>
      <li
        v-for="o in options" :key="o.key" role="option" tabindex="0" :aria-selected="o.key === modelValue" :class="{ on: o.key === modelValue }"
        @click="pick(o.key)" @keydown.enter.prevent="pick(o.key)" @keydown.space.prevent="pick(o.key)"
      >
        <component :is="o.icon ?? CircleDashed" :size="16" :stroke-width="2.5" :style="{ color: o.color }" aria-hidden="true" />{{ o.label }}
      </li>
    </ul>
  </span>
</template>
