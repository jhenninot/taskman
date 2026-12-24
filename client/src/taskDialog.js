import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const SIZE_KEY = 'taskman.taskDialog';

/**
 * Size of the task window, shared by its reading and editing modes: resizable from its bottom-right
 * corner, or full screen. Both are remembered. Put `dialog` as the ref of the window element.
 */
export function useTaskDialog() {
  const stored = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}');
  const full = ref(Boolean(stored.full));
  const size = ref(stored.width && stored.height ? { width: stored.width, height: stored.height } : null);
  const dialog = ref(null);
  const notesMax = ref(null); // the notes grow with the window
  const canResize = window.matchMedia('(min-width: 761px)').matches;
  const dialogStyle = computed(() => (full.value || !size.value ? {} : { width: `${size.value.width}px`, height: `${size.value.height}px` }));

  const remember = () => localStorage.setItem(SIZE_KEY, JSON.stringify({ full: full.value, ...(size.value ?? {}) }));
  function toggleFull() {
    full.value = !full.value;
    remember();
  }
  function resetSize() {
    size.value = null;
    full.value = false;
    localStorage.removeItem(SIZE_KEY);
    if (dialog.value) dialog.value.style.width = dialog.value.style.height = '';
  }

  let observer;
  let settled = false;
  onMounted(() => {
    observer = new ResizeObserver(() => {
      const el = dialog.value;
      if (!el) return;
      notesMax.value = Math.max(160, el.clientHeight - 470);
      // A size change made with the corner handle (not by opening, content or full screen) is kept.
      const { width, height } = el.style;
      if (settled && !full.value && width && height) {
        size.value = { width: parseInt(width, 10), height: parseInt(height, 10) };
        remember();
      }
    });
    observer.observe(dialog.value);
    setTimeout(() => { settled = true; }, 300);
  });
  onBeforeUnmount(() => observer?.disconnect());

  return { dialog, full, size, notesMax, canResize, dialogStyle, toggleFull, resetSize };
}
