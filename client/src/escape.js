import { onBeforeUnmount, onMounted } from 'vue';

/** Closes an overlay with Escape while it is mounted. */
export function useEscape(close) {
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.stopImmediatePropagation();
    close();
  };
  onMounted(() => document.addEventListener('keydown', onKey));
  onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
}
