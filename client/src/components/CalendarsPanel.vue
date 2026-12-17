<script setup>
import { CalendarPlus, Check, Pencil, RefreshCw, Trash2, X } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { api } from '../api.js';

/** Réglages › Agendas : secret iCal addresses (Google Agenda…) shown read-only on the dashboard. */
const emit = defineEmits(['changed']);
const COLORS = ['#0ea5e9', '#16a34a', '#9333ea', '#f97316', '#e11d48', '#64748b'];

const calendars = ref([]);
const name = ref('Google Agenda');
const url = ref('');
const color = ref(COLORS[0]);
const busy = ref(false);
const syncing = ref(null);
const msg = ref('');
const error = ref(false);
const showHelp = ref(false);
const editing = ref(null); // { id, name, color } of the calendar being renamed / recoloured

function startEdit(c) {
  editing.value = { id: c.id, name: c.name, color: c.color };
}
async function saveEdit(c) {
  const { name: n, color: col } = editing.value;
  if (!n.trim()) return;
  await update(c, { name: n.trim(), color: col });
  editing.value = null;
}

const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const when = (iso) => (iso ? fmt.format(new Date(iso)) : 'jamais');

async function load() {
  calendars.value = await api.calendars();
}
onMounted(() => load().catch((e) => { error.value = true; msg.value = e.message; }));

function report(c, verb) {
  error.value = Boolean(c.last_error);
  msg.value = c.last_error ? `« ${c.name} » : ${c.last_error}` : `« ${c.name} » ${verb} : ${c.event_count} rendez-vous.`;
}

async function add() {
  busy.value = true;
  msg.value = '';
  try {
    const c = await api.createCalendar({ name: name.value, url: url.value, color: color.value });
    url.value = '';
    name.value = 'Google Agenda';
    color.value = COLORS[(calendars.value.length + 1) % COLORS.length];
    report(c, 'ajouté');
    await load();
    emit('changed');
  } catch (e) {
    error.value = true;
    msg.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function update(c, patch) {
  try {
    Object.assign(c, await api.updateCalendar(c.id, patch));
    emit('changed');
  } catch (e) {
    error.value = true;
    msg.value = e.message;
  }
}

async function sync(c) {
  syncing.value = c.id;
  try {
    Object.assign(c, await api.syncCalendar(c.id));
    report(c, 'actualisé');
    emit('changed');
  } finally {
    syncing.value = null;
  }
}

async function remove(c) {
  if (!window.confirm(`Retirer l’agenda « ${c.name} » de Taskman ? (Rien n’est supprimé dans Google Agenda.)`)) return;
  await api.deleteCalendar(c.id);
  msg.value = '';
  await load();
  emit('changed');
}
</script>

<template>
  <section>
    <h3>Agendas</h3>
    <p class="hint">
      Affichez vos rendez-vous Google Agenda dans la colonne « Prochains jours » du tableau de bord (sur ordinateur), en lecture seule.
      Taskman relit l’agenda toutes les 15 minutes.
      <button type="button" class="link" @click="showHelp = !showHelp">{{ showHelp ? 'Masquer l’aide' : 'Où trouver l’adresse ?' }}</button>
    </p>
    <ol v-if="showHelp" class="cal-help">
      <li>Sur ordinateur, ouvrez <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener">Google Agenda › Paramètres</a>.</li>
      <li>À gauche, sous « Paramètres de mes agendas », cliquez sur l’agenda voulu.</li>
      <li>Tout en bas, copiez l’<strong>Adresse secrète au format iCal</strong> (elle finit par <code>basic.ics</code>).</li>
      <li>Collez-la ci-dessous. Répétez pour chaque agenda (perso, famille…).</li>
    </ol>
    <form class="cal-form" @submit.prevent="add">
      <input v-model="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" required />
      <div class="cal-form-row">
        <input v-model="name" maxlength="100" placeholder="Nom" required />
        <span class="cal-colors" role="radiogroup" aria-label="Couleur">
          <button
            v-for="c in COLORS" :key="c" type="button" role="radio" :aria-checked="color === c" :aria-label="c"
            :style="{ background: c }" @click="color = c"
          ></button>
        </span>
        <button class="primary" :disabled="busy"><CalendarPlus :size="16" /> {{ busy ? 'Lecture…' : 'Ajouter' }}</button>
      </div>
    </form>
    <p class="hint">L’adresse secrète donne accès à votre agenda : elle reste sur le serveur Taskman et n’est plus affichée.</p>
    <p v-if="msg" :class="error ? 'error' : 'hint'">{{ msg }}</p>
    <ul v-if="calendars.length" class="cal-list">
      <li v-for="c in calendars" :key="c.id" :class="{ off: !c.enabled }">
        <form v-if="editing?.id === c.id" class="cal-edit" @submit.prevent="saveEdit(c)">
          <input v-model="editing.name" maxlength="100" aria-label="Nom de l’agenda" required />
          <span class="cal-colors" role="radiogroup" aria-label="Couleur">
            <button
              v-for="col in COLORS" :key="col" type="button" role="radio" :aria-checked="editing.color === col" :aria-label="col"
              :style="{ background: col }" @click="editing.color = col"
            ></button>
            <input v-model="editing.color" type="color" class="cal-custom" title="Autre couleur" aria-label="Autre couleur" />
          </span>
          <button class="primary" title="Enregistrer" aria-label="Enregistrer"><Check :size="16" /></button>
          <button type="button" title="Annuler" aria-label="Annuler" @click="editing = null"><X :size="16" /></button>
        </form>
        <template v-else>
          <input type="checkbox" :checked="c.enabled" :aria-label="`Afficher ${c.name}`" @change="update(c, { enabled: $event.target.checked })" />
          <button type="button" class="cal-dot" :style="{ background: c.color }" title="Changer la couleur" :aria-label="`Changer la couleur de ${c.name}`" @click="startEdit(c)"></button>
          <span class="cal-name">
            <strong>{{ c.name }}</strong>
            <span class="hint">{{ c.host }} · {{ c.event_count }} rendez-vous · lu {{ when(c.last_sync_at) }}</span>
            <span v-if="c.last_error" class="error">{{ c.last_error }}</span>
          </span>
          <button type="button" title="Modifier le nom et la couleur" @click="startEdit(c)"><Pencil :size="16" /></button>
          <button type="button" title="Actualiser" :disabled="syncing === c.id" @click="sync(c)"><RefreshCw :size="16" :class="{ spin: syncing === c.id }" /></button>
          <button type="button" class="danger" title="Retirer" @click="remove(c)"><Trash2 :size="16" /></button>
        </template>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.cal-help { margin: 0 0 .6rem; padding-left: 1.2rem; display: grid; gap: .25rem; font-size: .9rem; }
.cal-form { display: grid; gap: .45rem; }
.cal-form-row { display: flex; gap: .5rem; align-items: center; }
.cal-form-row input { flex: 1; min-width: 0; }
.cal-form-row .primary { display: inline-flex; align-items: center; gap: .35rem; white-space: nowrap; }
.cal-colors { display: flex; gap: .25rem; }
.cal-colors button { width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 2px solid transparent; }
.cal-colors button[aria-checked='true'] { outline: 2px solid var(--text); outline-offset: 1px; }
.cal-list { list-style: none; padding: 0; margin: .6rem 0 0; display: grid; gap: .45rem; }
.cal-list li { display: flex; align-items: center; gap: .5rem; }
.cal-list li.off .cal-name { opacity: .55; }
.cal-name { flex: 1; min-width: 0; display: grid; }
.cal-name .hint, .cal-name .error { font-size: .8rem; overflow-wrap: anywhere; }
.cal-list button { display: inline-flex; align-items: center; }
.cal-dot { width: 18px; height: 18px; padding: 0; border-radius: 50%; border: none; flex: none; cursor: pointer; }
.cal-edit { flex: 1; display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.cal-edit > input { flex: 1; min-width: 8rem; }
.cal-custom { width: 22px; height: 22px; padding: 0; border: 1px solid var(--border); border-radius: 50%; overflow: hidden; cursor: pointer; }
.cal-custom::-webkit-color-swatch-wrapper { padding: 0; }
.cal-custom::-webkit-color-swatch { border: none; border-radius: 50%; }
.spin { animation: cal-spin 1s linear infinite; }
@keyframes cal-spin { to { transform: rotate(360deg); } }
</style>
