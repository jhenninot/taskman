<script setup>
import { Bell, ChevronLeft, ChevronRight, Plus, TriangleAlert } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useMonthFit } from '../monthFit.js';
import { DEFAULT_REMINDER_HOUR, dayKey, formatHour, isLate, parseDay } from '../dates.js';
import { byDue } from '../dashboard.js';
import { eventTime, eventsByDay } from '../agenda.js';
import { CALENDAR_MODES, containsToday, dayItems, periodDays, periodLabel, shiftAnchor } from '../calendar.js';
import { drag, vTaskDrag } from '../taskDrag.js';

/**
 * Calendar view of the dashboard: week (Monday → Sunday), 7 rolling days or month.
 * Each day is a drop zone: dropping a task on it sets its due date (App handles it through onTaskDropDay).
 * Rendez-vous from external calendars are read-only. On a phone, days become a vertical list and the
 * month a small calendar with the chosen day below it.
 */
const props = defineProps({
  tasks: { type: Array, required: true }, // tasks already filtered by client
  projectById: { type: Object, required: true },
  events: { type: Array, default: () => [] },
});
const emit = defineEmits(['open', 'new']);

const MODE_KEY = 'taskman.calendarMode';
const mode = ref(CALENDAR_MODES.some((m) => m.key === localStorage.getItem(MODE_KEY)) ? localStorage.getItem(MODE_KEY) : 'week');
watch(mode, (m) => localStorage.setItem(MODE_KEY, m));

// Small screens: list of days, mini month.
const media = window.matchMedia('(max-width: 760px)');
const mobile = ref(media.matches);
const onMedia = (e) => { mobile.value = e.matches; };
media.addEventListener('change', onMedia);
onBeforeUnmount(() => media.removeEventListener('change', onMedia));

// Today changes at midnight: refreshed every minute so « Aujourd'hui » stays right.
const now = ref(new Date());
const timer = setInterval(() => { now.value = new Date(); }, 60_000);
onBeforeUnmount(() => clearInterval(timer));
const todayKey = computed(() => dayKey(now.value));

const anchor = ref(new Date());
const selected = ref(dayKey(new Date())); // chosen day of the mini month (phone)
const isCurrent = computed(() => containsToday(mode.value, anchor.value, now.value));
function move(dir) {
  anchor.value = shiftAnchor(mode.value, anchor.value, dir);
  if (mode.value === 'month') selected.value = isCurrent.value ? todayKey.value : dayKey(anchor.value);
}
// Phone: a horizontal swipe changes the period (left = next, right = previous). The calendar follows the
// finger; released far or fast enough, it leaves on that side and the new period slides in from the other
// side, otherwise it springs back. A task being dragged (long press) or a vertical gesture (scroll) is not a swipe.
const LOCK = 10; // px before deciding between a swipe and a scroll
const OUT_MS = 180;
const IN_MS = 260;
const offset = ref(0); // horizontal shift of the calendar body, in px
const anim = ref(0); // duration of the running transition, ms (0 = follows the finger)
const width = () => document.querySelector('.cal')?.clientWidth || window.innerWidth;
const bodyStyle = computed(() => (offset.value || anim.value ? {
  transform: `translateX(${offset.value}px)`,
  opacity: 1 - Math.min(Math.abs(offset.value) / width(), 1) * 0.5,
  transition: anim.value ? `transform ${anim.value}ms ease-out, opacity ${anim.value}ms ease-out` : 'none',
} : null));
let touch = null; // { x, y, t, lock: null | 'x' | 'y' }
let busy = false;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const frame = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); });

/** Animated change of period: out on one side, in from the other (also used by the arrows). */
async function swipe(dir) {
  if (busy) return;
  busy = true;
  const w = width();
  anim.value = OUT_MS;
  offset.value = -dir * w;
  await wait(OUT_MS);
  move(dir);
  anim.value = 0;
  offset.value = dir * w * 0.6;
  await frame();
  anim.value = IN_MS;
  offset.value = 0;
  await wait(IN_MS);
  anim.value = 0;
  busy = false;
}
function onTouchStart(e) {
  touch = !busy && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), lock: null } : null;
}
function onTouchMove(e) {
  if (!touch || !mobile.value) return;
  if (drag.task) { cancelSwipe(); return; }
  const dx = e.touches[0].clientX - touch.x;
  const dy = e.touches[0].clientY - touch.y;
  if (!touch.lock) {
    if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
    touch.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
  }
  if (touch.lock !== 'x') return;
  anim.value = 0;
  offset.value = dx;
}
async function onTouchEnd(e) {
  const start = touch;
  touch = null;
  if (!start || start.lock !== 'x' || drag.task) { cancelSwipe(); return; }
  const dx = (e.changedTouches[0]?.clientX ?? start.x) - start.x;
  const speed = Math.abs(dx) / Math.max(Date.now() - start.t, 1); // px/ms
  if (Math.abs(dx) > width() * 0.25 || (speed > 0.5 && Math.abs(dx) > 40)) {
    swipe(dx < 0 ? 1 : -1);
    return;
  }
  cancelSwipe();
}
/** Springs back into place. */
async function cancelSwipe() {
  touch = null;
  if (!offset.value || busy) return;
  anim.value = 200;
  offset.value = 0;
  await wait(200);
  if (!busy) anim.value = 0;
}
function goToday() {
  anchor.value = new Date();
  selected.value = todayKey.value;
}
function setMode(m) {
  // Keep the shown period around the chosen day when switching modes.
  if (mode.value === 'month' && m !== 'month') anchor.value = parseDay(selected.value);
  if (m === 'days' && isCurrent.value) anchor.value = new Date();
  mode.value = m;
}
/** « + N » in a month cell: the week of that day. */
function openWeek(key) {
  anchor.value = parseDay(key);
  selected.value = key;
  mode.value = 'week';
}

// Month grid: as many items per cell as its height allows, then « + N autres ».
const monthGrid = ref(null);
const monthFit = useMonthFit(monthGrid);
const shownIn = (d) => { const all = items(d); return all.length > monthFit.value ? all.slice(0, Math.max(monthFit.value - 1, 1)) : all; };
const moreIn = (d) => items(d).length - shownIn(d).length;

const range = computed(() => periodLabel(mode.value, anchor.value, now.value));

const open = computed(() => props.tasks.filter((t) => !t.done && t.due_at).sort(byDue));
const late = computed(() => open.value.filter((t) => isLate(t.due_at, now.value)));

const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const weekdayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const days = computed(() => {
  const byDay = {};
  for (const t of open.value) (byDay[t.due_at] ??= []).push(t);
  const eventsOn = eventsByDay(props.events);
  const month = anchor.value.getMonth();
  const today = todayKey.value;
  const tomorrow = dayKey(new Date(now.value.getFullYear(), now.value.getMonth(), now.value.getDate() + 1));
  return periodDays(mode.value, anchor.value).map((date) => {
    const key = dayKey(date);
    const short = `${weekdayShort.format(date)} ${date.getDate()}`;
    return {
      key,
      date,
      num: date.getDate(),
      short,
      label: key === today ? 'Aujourd’hui' : key === tomorrow ? 'Demain' : short,
      long: weekdayLong.format(date),
      today: key === today,
      past: key < today,
      weekend: date.getDay() === 0 || date.getDay() === 6,
      outside: mode.value === 'month' && date.getMonth() !== month,
      tasks: byDay[key] ?? [],
      events: eventsOn[key] ?? [],
    };
  });
});
const selectedDay = computed(() => days.value.find((d) => d.key === selected.value) ?? days.value.find((d) => !d.outside));
const weekHeads = computed(() => days.value.slice(0, 7).map((d) => weekdayShort.format(d.date)));

// While a task hovers a day, it shows there as a dashed preview and is hidden on its current day
// (hidden, not removed: the dragged element must stay mounted to receive the end of the drag).
const shown = (d) => d.tasks;
const leaving = (t, d) => t.id === drag.task?.id && Boolean(drag.overDay) && drag.overDay !== d.key;
const preview = (d) => drag.task && drag.overDay === d.key && !d.tasks.some((t) => t.id === drag.task.id);
const hot = (d) => drag.task && drag.overDay === d.key;
const items = (d) => dayItems(d.key, d.events, shown(d));
const previewHour = computed(() => {
  const t = drag.task;
  return t?.due_at ? t.reminder_hour : (t?.reminder_hour ?? DEFAULT_REMINDER_HOUR);
});

const count = (d) => [
  d.events.length && `${d.events.length} rdv`,
  d.tasks.length && `${d.tasks.length} tâche${d.tasks.length > 1 ? 's' : ''}`,
].filter(Boolean).join(' · ');
const color = (t) => props.projectById[t.project_id]?.color ?? 'var(--muted)';
const eventTitle = (e, key) => [e.title, eventTime(e, key), e.location, e.calendar_name].filter(Boolean).join('\n');
/** Month cell: start time before the title of a timed rendez-vous. */
const monthTime = (e, key) => {
  const t = eventTime(e, key);
  return /^\d/.test(t) ? t.slice(0, 5) : '';
};
/** Mini month (phone): marks under the day number. */
const marks = (d) => ({ events: Math.min(d.events.length, 3), tasks: d.tasks.length });
</script>

<template>
  <div
    class="cal" :class="[`cal--${mode}`, { dragging: drag.task, mobile }]"
    @touchstart.passive="onTouchStart" @touchmove.passive="onTouchMove" @touchend="onTouchEnd" @touchcancel="cancelSwipe"
  >
    <div class="cal-bar">
      <div class="segmented" role="group" aria-label="Période">
        <button v-for="m in CALENDAR_MODES" :key="m.key" :aria-pressed="mode === m.key" @click="setMode(m.key)">
          {{ mobile ? m.short : m.label }}
        </button>
      </div>
      <span class="cal-nav">
        <button class="icon" :title="mode === 'month' ? 'Mois précédent' : 'Semaine précédente'" aria-label="Précédent" @click="swipe(-1)"><ChevronLeft :size="16" /></button>
        <button :disabled="isCurrent && (mode !== 'days' || days[0].today)" @click="goToday">{{ mobile ? 'Auj.' : 'Aujourd’hui' }}</button>
        <button class="icon" :title="mode === 'month' ? 'Mois suivant' : 'Semaine suivante'" aria-label="Suivant" @click="swipe(1)"><ChevronRight :size="16" /></button>
      </span>
      <b class="cal-range">{{ range }}</b>
      <span class="cal-hint hide-mobile">Glissez une tâche sur un jour pour fixer son échéance</span>
    </div>

    <div v-if="late.length && isCurrent" class="cal-late">
      <span class="cal-late-label"><TriangleAlert :size="14" aria-hidden="true" />En retard</span>
      <button v-for="t in late" :key="t.id" v-task-drag="t" class="dtask" @click="emit('open', t)">
        <i :style="{ background: color(t) }"></i><span class="dtask-title">{{ t.title }}</span>
      </button>
    </div>

    <div :key="`${mode}:${range}`" class="cal-body" :style="bodyStyle">
      <!-- Month on a computer: grid of weeks -->
      <div v-if="mode === 'month' && !mobile" ref="monthGrid" class="cal-month" :style="{ gridTemplateRows: `auto repeat(${days.length / 7}, minmax(110px, 1fr))` }">
        <div v-for="h in weekHeads" :key="h" class="cal-mhead">{{ h }}</div>
        <div
          v-for="d in days" :key="d.key" class="cal-mcell" :data-drop-day="d.key"
          :class="{ today: d.today, outside: d.outside, weekend: d.weekend, hot: hot(d) }"
        >
          <div class="cal-mnum"><span>{{ d.num }}</span><button class="cal-add" title="Nouvelle tâche ce jour" aria-label="Nouvelle tâche ce jour" @click="emit('new', d.key)"><Plus :size="13" /></button></div>
          <template v-for="it in shownIn(d)" :key="it.key">
            <div v-if="it.kind === 'event'" class="devent" :class="{ allday: it.e.all_day }" :style="{ '--ev': it.e.color }" :title="eventTitle(it.e, d.key)">
              <span class="dtask-title"><small v-if="monthTime(it.e, d.key)">{{ monthTime(it.e, d.key) }} </small>{{ it.e.title }}</span>
            </div>
            <button v-else v-task-drag="it.t" class="dtask" :class="{ late: d.past, leaving: leaving(it.t, d) }" @click="emit('open', it.t)">
              <i :style="{ background: color(it.t) }"></i><span class="dtask-title">{{ it.t.title }}</span>
            </button>
          </template>
          <div v-if="preview(d)" class="dtask incoming" aria-hidden="true">
            <i :style="{ background: color(drag.task) }"></i><span class="dtask-title">{{ drag.task.title }}</span>
          </div>
          <button v-if="moreIn(d)" class="link cal-more" @click="openWeek(d.key)">+ {{ moreIn(d) }} autre{{ moreIn(d) > 1 ? 's' : '' }}</button>
        </div>
      </div>

      <!-- Month on a phone: mini month, the chosen day below -->
      <template v-else-if="mode === 'month'">
        <div class="cal-mini">
          <span v-for="h in weekHeads" :key="h" class="cal-mini-head">{{ h.charAt(0) }}</span>
          <button
            v-for="d in days" :key="d.key" class="cal-mini-day" :data-drop-day="d.key"
            :class="{ today: d.today, outside: d.outside, sel: selectedDay?.key === d.key, hot: hot(d) }"
            :aria-label="`${d.long}${count(d) ? ` : ${count(d)}` : ''}`" @click="selected = d.key"
          >
            <span>{{ d.num }}</span>
            <span class="cal-marks">
              <i v-for="n in marks(d).events" :key="`e${n}`" class="ev"></i>
              <i v-if="marks(d).tasks" class="tk"></i>
            </span>
          </button>
        </div>
        <section
          v-if="selectedDay" class="cday" :data-drop-day="selectedDay.key"
          :class="{ today: selectedDay.today, hot: hot(selectedDay) }"
        >
          <div class="cday-head">
            <b>{{ selectedDay.today ? `Aujourd’hui · ${selectedDay.short}` : selectedDay.long }}</b>
            <small>{{ hot(selectedDay) ? 'déposer ici' : count(selectedDay) }}</small>
          </div>
          <template v-for="it in items(selectedDay)" :key="it.key">
            <div v-if="it.kind === 'event'" class="devent" :class="{ allday: it.e.all_day }" :style="{ '--ev': it.e.color }" :title="eventTitle(it.e, selectedDay.key)">
              <span class="dtask-title">{{ it.e.title }}</span><small>{{ eventTime(it.e, selectedDay.key) }}</small>
            </div>
            <button v-else v-task-drag="it.t" class="dtask" :class="{ late: selectedDay.past, leaving: leaving(it.t, selectedDay) }" @click="emit('open', it.t)">
              <i :style="{ background: color(it.t) }"></i><span class="dtask-title">{{ it.t.title }}</span>
              <small v-if="it.t.reminder_hour != null" class="dtask-bell"><Bell :size="12" aria-hidden="true" />{{ formatHour(it.t.reminder_hour) }}</small>
            </button>
          </template>
          <p v-if="!items(selectedDay).length" class="cday-empty">Rien ce jour-là</p>
          <button class="link cday-new" @click="emit('new', selectedDay.key)"><Plus :size="14" aria-hidden="true" />Tâche ce jour</button>
        </section>
      </template>

      <!-- Week / 7 days: one column per day (a list of days on a phone) -->
      <div v-else class="cal-cols">
        <section
          v-for="d in days" :key="d.key" class="cday" :data-drop-day="d.key"
          :class="{ today: d.today, weekend: d.weekend, past: d.past, hot: hot(d), empty: !items(d).length && !preview(d) }"
        >
          <div class="cday-head">
            <b>{{ mobile && (d.label !== d.short) ? `${d.label} · ${d.short}` : d.label }}</b>
            <small v-if="hot(d)">déposer ici</small>
            <small v-else-if="count(d)">{{ count(d) }}</small>
          </div>
          <template v-for="it in items(d)" :key="it.key">
            <div v-if="it.kind === 'event'" class="devent" :class="{ allday: it.e.all_day }" :style="{ '--ev': it.e.color }" :title="eventTitle(it.e, d.key)">
              <span class="dtask-title">{{ it.e.title }}</span><small>{{ eventTime(it.e, d.key) }}</small>
            </div>
            <button v-else v-task-drag="it.t" class="dtask" :class="{ late: d.past, leaving: leaving(it.t, d) }" @click="emit('open', it.t)">
              <i :style="{ background: color(it.t) }"></i><span class="dtask-title">{{ it.t.title }}</span>
              <small v-if="it.t.reminder_hour != null" class="dtask-bell" title="Rappel"><Bell :size="12" aria-hidden="true" />{{ formatHour(it.t.reminder_hour) }}</small>
            </button>
          </template>
          <div v-if="preview(d)" class="dtask incoming" aria-hidden="true">
            <i :style="{ background: color(drag.task) }"></i><span class="dtask-title">{{ drag.task.title }}</span>
            <small v-if="previewHour != null" class="dtask-bell"><Bell :size="12" aria-hidden="true" />{{ formatHour(previewHour) }}</small>
          </div>
          <button class="cday-add" title="Nouvelle tâche ce jour" aria-label="Nouvelle tâche ce jour" @click="emit('new', d.key)"><Plus :size="14" /></button>
        </section>
      </div>
    </div>
  </div>
</template>
