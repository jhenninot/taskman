<script setup>
import {
  Bell, CalendarClock, CalendarDays, ChevronRight, Clock, Inbox, PartyPopper, Sun, TriangleAlert,
} from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { formatDue } from '../dates.js';
import { stageColor, summarize } from '../dashboard.js';

const props = defineProps({
  mode: { type: String, required: true }, // 'cards' | 'agenda'
  user: { type: Object, required: true },
  projects: { type: Array, required: true },
  tasks: { type: Array, required: true },
  projectById: { type: Object, required: true },
});
const emit = defineEmits(['open', 'toggle', 'select', 'new-project']);

const TODO_LIMIT = 6;
const INBOX_LIMIT = 6;
const RING = 2 * Math.PI * 16;

const s = computed(() => summarize(props.projects, props.tasks));
const today = computed(() => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()));

// Cards view
const toHandle = computed(() => [...s.value.buckets.late, ...s.value.buckets.today, ...s.value.buckets.week]);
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
const groups = computed(() => [
  { key: 'late', label: 'En retard', icon: TriangleAlert },
  { key: 'today', label: 'Aujourd’hui', icon: Sun },
  { key: 'week', label: '7 prochains jours', icon: CalendarDays },
  { key: 'later', label: 'Plus tard', icon: CalendarClock },
  { key: 'none', label: 'Sans date', icon: Inbox },
].map((g) => ({ ...g, tasks: s.value.buckets[g.key].filter(keep) })).filter((g) => g.tasks.length));
</script>

<template>
  <div class="dashboard">
    <p class="hello">Bonjour {{ user.username }} · {{ today }}</p>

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
          <ul v-if="toHandle.length" class="tasks">
            <li v-for="t in shownTodo" :key="t.id" class="task">
              <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
              <button class="task-body" @click="emit('open', t)">
                <span class="task-title">{{ t.title }}</span>
                <span class="meta">
                  <span class="due" :class="{ late: new Date(t.due_at) < new Date() }">
                    <Clock :size="14" aria-hidden="true" />{{ formatDue(t.due_at) }}
                    <Bell v-if="t.reminder_minutes !== null" :size="14" aria-label="Rappel actif" />
                  </span>
                  <span v-if="t.project_id" class="project">
                    <i class="dot" :style="{ background: projectById[t.project_id]?.color }"></i>{{ projectById[t.project_id]?.name }}
                  </span>
                </span>
              </button>
            </li>
          </ul>
          <p v-else class="empty small"><PartyPopper :size="28" aria-hidden="true" /><span>Rien d’urgent cette semaine</span></p>
          <button v-if="toHandle.length > TODO_LIMIT" class="link" @click="showAllTodo = !showAllTodo">
            {{ showAllTodo ? 'Voir moins' : `Voir les ${toHandle.length} tâches` }}
          </button>
        </section>

        <section>
          <h2>Projets</h2>
          <div v-if="s.projectCards.length" class="pgrid">
            <button v-for="c in s.projectCards" :key="c.project.id" class="pcard" @click="emit('select', c.project.id)">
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
                <span v-if="c.next" class="next" :class="{ late: new Date(c.next.due_at) < new Date() }">
                  <Clock :size="14" aria-hidden="true" /><span>{{ c.next.title }} · {{ formatDue(c.next.due_at) }}</span>
                </span>
              </span>
            </button>
          </div>
          <p v-else class="hint">Aucun projet. <button class="link" @click="emit('new-project')">Créer un projet</button></p>

          <h2 class="mt">Hors projet</h2>
          <ul v-if="s.inbox.length" class="tasks">
            <li v-for="t in s.inbox.slice(0, INBOX_LIMIT)" :key="t.id" class="task">
              <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
              <button class="task-body" @click="emit('open', t)">
                <span class="task-title">{{ t.title }}</span>
                <span v-if="t.due_at" class="meta">
                  <span class="due" :class="{ late: new Date(t.due_at) < new Date() }">
                    <Clock :size="14" aria-hidden="true" />{{ formatDue(t.due_at) }}
                    <Bell v-if="t.reminder_minutes !== null" :size="14" aria-label="Rappel actif" />
                  </span>
                </span>
              </button>
            </li>
          </ul>
          <p v-else class="hint">Aucune tâche hors projet.</p>
          <button v-if="s.inbox.length > INBOX_LIMIT" class="link" @click="emit('select', 'inbox')">
            Voir les {{ s.inbox.length }} tâches hors projet <ChevronRight :size="14" aria-hidden="true" />
          </button>
        </section>
      </div>
    </template>

    <template v-else>
      <div v-if="s.projectCards.length" class="chips">
        <button v-for="c in s.projectCards" :key="c.project.id" class="chip" @click="emit('select', c.project.id)">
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
        <h3><component :is="g.icon" :size="16" aria-hidden="true" />{{ g.label }}<span class="badge">{{ g.tasks.length }}</span></h3>
        <ul class="tasks">
          <li v-for="t in g.tasks" :key="t.id" class="task">
            <input type="checkbox" :checked="t.done" :aria-label="`Terminer ${t.title}`" @change="emit('toggle', t)" />
            <button class="task-body" @click="emit('open', t)">
              <span class="task-title">{{ t.title }}</span>
              <span v-if="t.due_at || t.project_id" class="meta">
                <span v-if="t.due_at" class="due" :class="{ late: g.key === 'late' }">
                  <Clock :size="14" aria-hidden="true" />{{ formatDue(t.due_at) }}
                  <Bell v-if="t.reminder_minutes !== null" :size="14" aria-label="Rappel actif" />
                </span>
                <span v-if="t.project_id" class="project">
                  <i class="dot" :style="{ background: projectById[t.project_id]?.color }"></i>{{ projectById[t.project_id]?.name }}
                </span>
              </span>
            </button>
          </li>
        </ul>
      </section>
      <p v-if="!groups.length" class="empty"><PartyPopper :size="36" aria-hidden="true" /><span>Rien à faire</span></p>
    </template>
  </div>
</template>
