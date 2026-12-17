import { onBeforeUnmount, ref, watch } from 'vue';

/**
 * Number of items (rendez-vous or tasks) that fit in a cell of the month grid, from the height of its
 * first week row: the day number line takes ~22 px and each item ~20 px. At least 2.
 */
export function useMonthFit(gridRef, { head = 22, item = 20, min = 2 } = {}) {
  const fit = ref(3);
  const measure = () => {
    const cell = gridRef.value?.querySelector('.cal-mcell');
    if (!cell) return;
    fit.value = Math.max(min, Math.floor((cell.clientHeight - head - 6) / item));
  };
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  watch(gridRef, (el, old) => {
    if (old) observer?.unobserve(old);
    if (el) { observer?.observe(el); measure(); }
  }, { flush: 'post' });
  onBeforeUnmount(() => observer?.disconnect());
  return fit;
}
