<script setup>
import { Bell, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { DEFAULT_REMINDER_HOUR, dayKey, formatHour, isLate, parseDay } from '../dates.js';
import { byDue } from '../dashboard.js';
import { drag, vTaskDrag } from '../taskDrag.js';

/**
 * Calendar column on the right of the dashboard (desktop): the next days, one drop zone per day.
 * Dropping a task on a day sets its due date to that day (App handles it through onTaskDropDay).
 */
const props = defineProps({
  tasks: { type: Array, required: true }, // tasks already filtered by client
  projectById: { type: Object, required: true },
});
const emit = defineEmits(['open']);

const DAYS = 12;
const offset = ref(0); // first shown day, in days from today (moves by a week)

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' });
const short = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

const open = computed(() => props.tasks.filter((t) => !t.done && t.due_at).sort(byDue));
const late = computed(() => open.value.filter((t) => isLate(t.due_at)));

const days = computed(() => {
  const today = new Date();
  const byDay = {};
  for (const t of open.value) (byDay[t.due_at] ??= []).push(t);
  return Array.from({ length: DAYS }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset.value + i);
    const n = offset.value + i;
    const key = dayKey(date);
    return {
      key,
      label: n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : n === -1 ? 'Hier' : weekday.format(date),
      today: n === 0,
      weekend: date.getDay() === 0 || date.getDay() === 6,
      tasks: byDay[key] ?? [],
    };
  });
});
const range = computed(() => {
  const first = days.value[0].key.split('-').map(Number);
  const last = days.value[DAYS - 1].key.split('-').map(Number);
  return `${short.format(new Date(first[0], first[1] - 1, first[2]))} → ${short.format(new Date(last[0], last[1] - 1, last[2]))}`;
});

const color = (t) => props.projectById[t.project_id]?.color ?? 'var(--muted)';
// While a task hovers a day, it shows there as a dashed preview (and leaves its current day).
const shown = (d) => d.tasks.filter((t) => !(t.id === drag.task?.id && drag.overDay && drag.overDay !== d.key));
const preview = (d) => drag.task && drag.overDay === d.key && !d.tasks.some((t) => t.id === drag.task.id);
// Reminder hour shown next to a task (the default one for a task that had no due date yet).
const reminderOf = (t) => (t.done ? null : t.reminder_hour);
const previewHour = computed(() => {
  const t = drag.task;
  return t?.due_at ? t.reminder_hour : (t?.reminder_hour ?? DEFAULT_REMINDER_HOUR);
});
</script>

<template>
  <aside class="daycol" :class="{ dragging: drag.task }" aria-label="Prochains jours">
    <h3 class="daycol-title"><CalendarDays :size="18" aria-hidden="true" />Prochains jours</h3>
    <div class="daycol-nav">
      <span>{{ range }}</span>
      <span class="daycol-btns">
        <button class="icon" title="Semaine précédente" aria-label="Semaine précédente" @click="offset -= 7"><ChevronLeft :size="16" /></button>
        <button :disabled="offset === 0" @click="offset = 0">Auj.</button>
        <button class="icon" title="Semaine suivante" aria-label="Semaine suivante" @click="offset += 7"><ChevronRight :size="16" /></button>
      </span>
    </div>

    <div class="daycol-scroll">
      <section v-if="late.length && offset === 0" class="dday late">
        <div class="dday-head"><b>En retard</b><small>{{ late.length }}</small></div>
        <button v-for="t in late" :key="t.id" v-task-drag="t" class="dtask" @click="emit('open', t)">
          <i :style="{ background: color(t) }"></i><span class="dtask-title">{{ t.title }}</span>
          <small>{{ short.format(parseDay(t.due_at)) }}</small>
        </button>
      </section>

      <section
        v-for="d in days" :key="d.key" class="dday" :data-drop-day="d.key"
        :class="{ today: d.today, weekend: d.weekend, hot: drag.task && drag.overDay === d.key }"
      >
        <div class="dday-head">
          <b>{{ d.label }}</b>
          <small v-if="drag.task && drag.overDay === d.key">déposer ici</small>
          <small v-else-if="d.tasks.length">{{ d.tasks.length }} tâche{{ d.tasks.length > 1 ? 's' : '' }}</small>
        </div>
        <button v-for="t in shown(d)" :key="t.id" v-task-drag="t" class="dtask" @click="emit('open', t)">
          <i :style="{ background: color(t) }"></i><span class="dtask-title">{{ t.title }}</span>
          <small v-if="reminderOf(t) != null" class="dtask-bell" title="Rappel"><Bell :size="12" aria-hidden="true" />{{ formatHour(t.reminder_hour) }}</small>
        </button>
        <div v-if="preview(d)" class="dtask incoming" aria-hidden="true">
          <i :style="{ background: color(drag.task) }"></i><span class="dtask-title">{{ drag.task.title }}</span>
          <small v-if="previewHour != null" class="dtask-bell"><Bell :size="12" aria-hidden="true" />{{ formatHour(previewHour) }}</small>
        </div>
      </section>
    </div>
    <p class="daycol-hint">Glissez une tâche sur un jour pour fixer son échéance.</p>
  </aside>
</template>
