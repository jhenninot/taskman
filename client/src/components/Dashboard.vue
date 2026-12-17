<script setup>
import {
  CalendarClock, ChevronsUp, MapPin, CalendarDays, ChevronRight, Clock, Inbox, PartyPopper, Sun, TriangleAlert,
} from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { formatDue, isLate } from '../dates.js';
import { filterByClient, groupByClient } from '../clients.js';
import { byPriorityThenDue, stageColor, summarize } from '../dashboard.js';
import TaskInfo from './TaskInfo.vue';
import { fileDrag } from '../attachments.js';
import { dropClass, vTaskDrag } from '../taskDrag.js';
import { isUrgent } from '../priority.js';
import { eventDays, eventTime } from '../agenda.js';
import { dayKey } from '../dates.js';

const props = defineProps({
  mode: { type: String, required: true }, // 'cards' | 'agenda'
  user: { type: Object, required: true },
  projects: { type: Array, required: true },
  tasks: { type: Array, required: true },
  projectById: { type: Object, required: true },
  clients: { type: Array, default: () => [] },
  clientById: { type: Object, default: () => ({}) },
  clientFilter: { type: [String, Number], default: 'all' },
  events: { type: Array, default: () => [] }, // read-only rendez-vous from external calendars
});
const emit = defineEmits(['open', 'toggle', 'select', 'new-project', 'update:clientFilter']);

const TODO_LIMIT = 6;
const INBOX_LIMIT = 6;
const RING = 2 * Math.PI * 16;

// Client filter: shown once at least one active client exists.
const activeClients = computed(() => props.clients.filter((c) => !c.archived || c.id === props.clientFilter));
const hasOrphans = computed(() => props.projects.some((p) => !p.client_id) || props.tasks.some((t) => !t.project_id && !t.done));
const filtered = computed(() => filterByClient(props.projects, props.tasks, props.clientFilter));
const s = computed(() => summarize(filtered.value.projects, filtered.value.tasks));

// Project cards grouped by client (only when every client is shown and clients exist).
const cardGroups = computed(() => {
  if (props.clientFilter !== 'all' || !props.clients.length) return [{ client: undefined, cards: s.value.projectCards }];
  const cardById = Object.fromEntries(s.value.projectCards.map((c) => [c.project.id, c]));
  return groupByClient(filtered.value.projects, props.clients).map((g) => {
    const cards = g.projects.map((p) => cardById[p.id]);
    return { client: g.client, cards, open: cards.reduce((n, c) => n + c.open, 0), late: cards.reduce((n, c) => n + c.late, 0) };
  });
});
const clientOf = (t) => props.clientById[props.projectById[t.project_id]?.client_id];
const today = computed(() => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()));

// Cards view
// Highest priority first (« Traitement immédiat » on top, even without a due date), then by due date.
const toHandle = computed(() => {
  const dated = [...s.value.buckets.late, ...s.value.buckets.today, ...s.value.buckets.week];
  const urgentUndated = filtered.value.tasks.filter((t) => isUrgent(t) && !t.due_at);
  return [...urgentUndated, ...dated].sort(byPriorityThenDue);
});
const urgentCount = computed(() => filtered.value.tasks.filter(isUrgent).length);
const showAllTodo = ref(false);
const shownTodo = computed(() => (showAllTodo.value ? toHandle.value : toHandle.value.slice(0, TODO_LIMIT)));
const kpis = computed(() => [
  { key: 'late', label: 'En retard', icon: TriangleAlert, value: s.value.counts.late, view: 'today', late: true },
  { key: 'today', label: 'Aujourd’hui', icon: Sun, value: s.value.counts.today, view: 'today' },
  { key: 'week', label: '7 prochains jours', icon: CalendarDays, value: s.value.counts.week, view: 'upcoming' },
  { key: 'inbox', label: 'Hors projet', icon: Inbox, value: s.value.counts.inbox, view: 'inbox' },
]);

// Agenda view
const filter = ref('all');
const filters = [
  { key: 'all', label: 'Tout' },
  { key: 'projects', label: 'Projets' },
  { key: 'inbox', label: 'Hors projet' },
];
const keep = (t) => filter.value === 'all' || (filter.value === 'inbox' ? !t.project_id : Boolean(t.project_id));
// Rendez-vous (external calendars) of today and of the next 7 days, each shown once on its first day there.
const dayLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const agendaEvents = computed(() => {
  const now = new Date();
  const keys = Array.from({ length: 8 }, (_, i) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  const out = { today: [], week: [] };
  if (filter.value !== 'all') return out;
  for (const e of props.events) {
    const key = eventDays(e).find((k) => keys.includes(k));
    if (!key) continue;
    // Today's timed rendez-vous that are over are left out.
    if (key === keys[0] && !e.all_day && new Date(e.end_at) < now) continue;
    const [y, m, d] = key.split('-').map(Number);
    out[key === keys[0] ? 'today' : 'week'].push({
      e, key: `${e.id}-${key}`, when: `${key === keys[0] ? '' : `${dayLabel.format(new Date(y, m - 1, d))} · `}${eventTime(e, key)}`,
    });
  }
  return out;
});
const groups = computed(() => [
  { key: 'late', label: 'En retard', icon: TriangleAlert },
  { key: 'today', label: 'Aujourd’hui', icon: Sun },
  { key: 'week', label: '7 prochains jours', icon: CalendarDays },
  { key: 'later', label: 'Plus tard', icon: CalendarClock },
  { key: 'none', label: 'Sans date', icon: Inbox },
].map((g) => ({ ...g, tasks: s.value.buckets[g.key].filter(keep), events: agendaEvents.value[g.key] ?? [] }))
  .filter((g) => g.tasks.length || g.events.length));
</script>

<template>
  <div class="dashboard">
    <p class="hello">Bonjour {{ user.username }} · {{ today }}</p>
    <div v-if="activeClients.length" class="cfilter" role="group" aria-label="Filtrer par client">
      <button :aria-pressed="clientFilter === 'all'" @click="emit('update:clientFilter', 'all')">Tous les clients</button>
      <button v-for="c in activeClients" :key="c.id" :aria-pressed="clientFilter === c.id" @click="emit('update:clientFilter', c.id)">
        <i class="dot" :style="{ background: c.color }"></i>{{ c.name }}
      </button>
      <button v-if="hasOrphans" :aria-pressed="clientFilter === 'none'" @click="emit('update:clientFilter', 'none')">Sans client</button>
    </div>

    <template v-if="mode === 'cards'">
      <div class="kpis">
        <button v-for="k in kpis" :key="k.key" class="kpi" :class="{ late: k.late && k.value }" @click="emit('select', k.view)">
          <component :is="k.icon" :size="20" aria-hidden="true" />
          <span class="kv">{{ k.value }}</span>
          <span class="kl">{{ k.label }}</span>
        </button>
      </div>

      <div class="dash-cols">
        <section>
          <h2>À traiter</h2>
          <p v-if="urgentCount" class="urgent-count"><ChevronsUp :size="16" :stroke-width="2.5" aria-hidden="true" />{{ urgentCount }} en traitement immédiat</p>
          <ul v-if="toHandle.length" class="tasks">
            <li v-for="t in shownTodo" :key="t.id" v-task-drag="t" class="task" :class="{ urgent: isUrgent(t), 'file-hot': fileDrag.over === t.id }" :data-file-task="t.id">
              <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
              <TaskInfo :task="t" :project-by-id="projectById" :client-by-id="clientById" @open="emit('open', t)" />
            </li>
          </ul>
          <p v-else class="empty small"><PartyPopper :size="28" aria-hidden="true" /><span>Rien d’urgent cette semaine</span></p>
          <button v-if="toHandle.length > TODO_LIMIT" class="link" @click="showAllTodo = !showAllTodo">
            {{ showAllTodo ? 'Voir moins' : `Voir les ${toHandle.length} tâches` }}
          </button>
        </section>

        <section>
          <h2>Projets</h2>
          <template v-for="g in cardGroups" :key="g.client === undefined ? 'flat' : (g.client?.id ?? 'none')">
          <h3 v-if="g.client !== undefined" class="cgroup-title">
            <i v-if="g.client" class="dot" :style="{ background: g.client.color }"></i>{{ g.client?.name ?? 'Sans client' }}
            <span class="hint">· {{ g.open }} tâche{{ g.open > 1 ? 's' : '' }} ouverte{{ g.open > 1 ? 's' : '' }}</span>
            <span v-if="g.late" class="hint late">· {{ g.late }} en retard</span>
          </h3>
          <div v-if="g.cards.length" class="pgrid">
            <button
              v-for="c in g.cards" :key="c.project.id" class="pcard" :class="dropClass(c.project.id)" :data-drop-project="c.project.id"
              @click="emit('select', c.project.id)"
            >
              <span class="pcard-head">
                <span class="pname"><i class="dot" :style="{ background: c.project.color }"></i><span>{{ c.project.name }}</span></span>
                <span v-if="c.late" class="badge danger">{{ c.late }} en retard</span>
              </span>
              <span class="pbar" role="img" :aria-label="`${c.percent} % terminé`">
                <template v-for="(st, i) in c.stages" :key="st.id">
                  <span v-if="st.count" :style="{ flex: st.count, background: stageColor(c.project.color, st, i, c.stages) }"></span>
                </template>
              </span>
              <span class="legend">
                <span v-for="(st, i) in c.stages" :key="st.id">
                  <i :style="{ background: stageColor(c.project.color, st, i, c.stages) }"></i>{{ st.name }} <b>{{ st.count }}</b>
                </span>
              </span>
              <span class="pfoot">
                <span class="pct">{{ c.total ? `${c.percent} % terminé` : 'Aucune tâche' }}</span>
                <span v-if="c.next" class="next" :class="{ late: isLate(c.next.due_at) }">
                  <Clock :size="14" aria-hidden="true" /><span>{{ c.next.title }} · {{ formatDue(c.next.due_at) }}</span>
                </span>
              </span>
            </button>
          </div>
          </template>
          <p v-if="!s.projectCards.length" class="hint">
            {{ clientFilter === 'all' ? 'Aucun projet.' : 'Aucun projet pour ce filtre.' }}
            <button class="link" @click="emit('new-project')">Créer un projet</button>
          </p>

          <template v-if="typeof clientFilter !== 'number'">
          <h2 class="mt">Hors projet</h2>
          <ul v-if="s.inbox.length" class="tasks">
            <li v-for="t in s.inbox.slice(0, INBOX_LIMIT)" :key="t.id" v-task-drag="t" class="task" :class="{ urgent: isUrgent(t), 'file-hot': fileDrag.over === t.id }" :data-file-task="t.id">
              <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
              <TaskInfo :task="t" :project-by-id="projectById" :client-by-id="clientById" @open="emit('open', t)" />
            </li>
          </ul>
          <p v-else class="hint">Aucune tâche hors projet.</p>
          <button v-if="s.inbox.length > INBOX_LIMIT" class="link" @click="emit('select', 'inbox')">
            Voir les {{ s.inbox.length }} tâches hors projet <ChevronRight :size="14" aria-hidden="true" />
          </button>
          </template>
        </section>
      </div>
    </template>

    <template v-else>
      <div v-if="s.projectCards.length" class="chips">
        <button
          v-for="c in s.projectCards" :key="c.project.id" class="chip" :class="dropClass(c.project.id)" :data-drop-project="c.project.id"
          @click="emit('select', c.project.id)"
        >
          <svg width="44" height="44" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="16" fill="none" stroke="var(--border)" stroke-width="5" />
            <circle
              v-if="c.percent" cx="20" cy="20" r="16" fill="none" :stroke="c.project.color" stroke-width="5" stroke-linecap="round"
              :stroke-dasharray="`${(RING * c.percent) / 100} ${RING}`" transform="rotate(-90 20 20)"
            />
            <text x="20" y="24" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">{{ c.percent }}%</text>
          </svg>
          <span class="chip-text">
            <b>{{ c.project.name }}</b>
            <span>{{ c.open }} ouverte{{ c.open > 1 ? 's' : '' }} · {{ c.inProgress }} en cours</span>
            <span v-if="c.late" class="late"><TriangleAlert :size="13" aria-hidden="true" />{{ c.late }} en retard</span>
            <span v-else-if="c.next"><Clock :size="13" aria-hidden="true" />{{ formatDue(c.next.due_at) }}</span>
          </span>
        </button>
      </div>

      <div class="segmented filter" role="group" aria-label="Filtrer">
        <button v-for="f in filters" :key="f.key" :aria-pressed="filter === f.key" @click="filter = f.key">{{ f.label }}</button>
      </div>

      <section v-for="g in groups" :key="g.key" class="grp" :class="{ danger: g.key === 'late' }">
        <h3><component :is="g.icon" :size="16" aria-hidden="true" />{{ g.label }}<span class="badge">{{ g.tasks.length + g.events.length }}</span></h3>
        <ul v-if="g.events.length" class="agenda-events">
          <li v-for="x in g.events" :key="x.key" class="aevent" :style="{ '--ev': x.e.color }" :title="x.e.calendar_name">
            <span class="aevent-when">{{ x.when }}</span>
            <span class="aevent-title">{{ x.e.title }}</span>
            <small v-if="x.e.location" class="aevent-where"><MapPin :size="12" aria-hidden="true" />{{ x.e.location }}</small>
          </li>
        </ul>
        <ul v-if="g.tasks.length" class="tasks">
          <li v-for="t in g.tasks" :key="t.id" v-task-drag="t" class="task" :class="{ urgent: isUrgent(t), 'file-hot': fileDrag.over === t.id }" :data-file-task="t.id">
            <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
            <TaskInfo :task="t" :project-by-id="projectById" :client-by-id="clientById" @open="emit('open', t)" />
          </li>
        </ul>
      </section>
      <p v-if="!groups.length" class="empty"><PartyPopper :size="36" aria-hidden="true" /><span>Rien à faire</span></p>
    </template>
  </div>
</template>
