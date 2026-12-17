<script setup>
import { CalendarCheck, Check, Copy, RefreshCw, Trash2 } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { api } from '../api.js';

/** Réglages › Mes tâches dans Outlook : secret iCal address publishing the tasks with a due day. */
const feed = ref({ url: null });
const busy = ref(false);
const copied = ref(false);
const confirmRenew = ref(false);
const msg = ref('');
const showHelp = ref(false);

onMounted(async () => {
  feed.value = await api.taskFeed().catch(() => ({ url: null }));
});

async function run(action) {
  busy.value = true;
  msg.value = '';
  copied.value = false;
  try {
    await action();
  } catch (e) {
    msg.value = e.message;
  } finally {
    busy.value = false;
    confirmRenew.value = false;
  }
}
const renew = () => run(async () => {
  feed.value = await api.renewTaskFeed();
});
const remove = () => run(async () => {
  await api.deleteTaskFeed();
  feed.value = { url: null };
});
async function copy() {
  await navigator.clipboard.writeText(feed.value.url);
  copied.value = true;
}
const when = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
</script>

<template>
  <section>
    <h3>Mes tâches dans Outlook</h3>
    <p class="hint">
      Une adresse secrète publie vos tâches non terminées qui ont une échéance, comme un agenda en lecture seule :
      une tâche = un événement « journée entière » (marqué libre), les tâches en retard sont reportées sur aujourd’hui.
      Outlook, Google Agenda ou un téléphone peuvent s’y abonner.
    </p>
    <div v-if="!feed.url" class="actions">
      <button type="button" class="primary" :disabled="busy" @click="renew"><CalendarCheck :size="16" /> Créer l’adresse d’abonnement</button>
    </div>
    <template v-else>
      <div class="feed-url">
        <code>{{ feed.url }}</code>
        <button type="button" :title="copied ? 'Copié' : 'Copier'" @click="copy">
          <Check v-if="copied" :size="16" /><Copy v-else :size="16" />
        </button>
      </div>
      <p class="hint">
        {{ feed.last_used_at ? `Dernière lecture : ${when(feed.last_used_at)}` : 'Pas encore lue par un agenda.' }}
        Gardez cette adresse pour vous : elle donne accès à vos tâches sans mot de passe.
      </p>
      <div class="actions">
        <button type="button" @click="showHelp = !showHelp">{{ showHelp ? 'Masquer l’aide' : 'Comment l’ajouter à Outlook ?' }}</button>
        <template v-if="!confirmRenew">
          <button type="button" :disabled="busy" @click="confirmRenew = true"><RefreshCw :size="16" /> Changer l’adresse</button>
          <button type="button" class="danger" :disabled="busy" title="Désactiver l’adresse" @click="remove"><Trash2 :size="16" /></button>
        </template>
        <template v-else>
          <span class="hint">L’ancienne adresse cessera de marcher.</span>
          <button type="button" class="primary" :disabled="busy" @click="renew">Confirmer</button>
          <button type="button" @click="confirmRenew = false">Annuler</button>
        </template>
      </div>
      <ol v-if="showHelp" class="steps">
        <li><strong>Outlook classique (Windows)</strong> : Fichier › Paramètres du compte › Paramètres du compte…, onglet
          <strong>Calendriers Internet</strong>, Nouveau…, collez l’adresse, puis OK. Ou, dans le Calendrier :
          Ajouter un calendrier › À partir d’Internet.</li>
        <li><strong>Nouvel Outlook / Outlook web</strong> : Calendrier › Ajouter un calendrier › S’abonner à partir du web.</li>
        <li>Outlook relit l’adresse de lui-même, en général toutes les heures environ : une tâche modifiée n’y apparaît pas tout de suite.</li>
      </ol>
    </template>
    <p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>

<style scoped>
.actions button { display: inline-flex; align-items: center; gap: .35rem; }
.feed-url { display: flex; gap: .4rem; align-items: center; margin: .4rem 0; }
.feed-url code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: .8rem; background: var(--bg); padding: .35rem .5rem; border-radius: 6px; }
.steps { margin: .5rem 0 0; padding-left: 1.2rem; display: grid; gap: .3rem; font-size: .9rem; }
</style>
