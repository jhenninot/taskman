<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { nativeCall, onNativeEvent } from '../native.js';

const props = defineProps({ focus: { type: Boolean, default: false } });
const emit = defineEmits(['updated']);

const info = ref(null);
const update = ref(null); // { current, available, latest }
const msg = ref('');
const busy = ref(false);
const progress = ref(null);
const root = ref(null);
let stopProgress = () => {};

async function refreshInfo() {
  info.value = await nativeCall('getInfo').catch(() => null);
}

async function check() {
  busy.value = true;
  msg.value = '';
  try {
    update.value = await nativeCall('checkUpdate');
    emit('updated', update.value.available ? update.value.latest : null);
    if (!update.value.available) msg.value = 'L’application est à jour.';
  } catch (e) {
    msg.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function install() {
  busy.value = true;
  msg.value = '';
  progress.value = 0;
  try {
    await nativeCall('installUpdate');
    msg.value = 'Confirmez l’installation dans la fenêtre d’Android.';
  } catch (e) {
    msg.value = e.message;
  } finally {
    busy.value = false;
    progress.value = null;
    refreshInfo();
  }
}

async function enableNotifications() {
  const { granted } = await nativeCall('requestNotifications').catch(() => ({ granted: false }));
  msg.value = granted ? 'Notifications autorisées.' : 'Notifications refusées : autorisez-les dans les réglages Android de Taskman.';
  refreshInfo();
}

async function changeServer() {
  if (!confirm('Changer de serveur Taskman ? L’application reviendra à l’écran de configuration.')) return;
  await nativeCall('resetServer').catch((e) => { msg.value = e.message; });
}

onMounted(async () => {
  stopProgress = onNativeEvent('updateProgress', ({ percent }) => { progress.value = percent; });
  await refreshInfo();
  if (props.focus) {
    root.value?.scrollIntoView({ block: 'start' });
    check();
  }
});
onUnmounted(() => stopProgress());
</script>

<template>
  <section ref="root">
    <h3>Application Android</h3>
    <p class="hint">
      Version {{ info?.version ?? '…' }}<template v-if="info?.serverUrl"> · serveur {{ info.serverUrl }}</template>
    </p>
    <p class="hint">
      Les rappels sont programmés sur le téléphone et sonnent à l’heure, même hors connexion.
      Le widget « Aujourd’hui » s’ajoute depuis l’écran d’accueil.
    </p>
    <div v-if="info && !info.notifications" class="actions">
      <button type="button" class="primary" @click="enableNotifications">Autoriser les notifications</button>
    </div>
    <div v-if="update?.available" class="update-box">
      <strong>Taskman {{ update.latest.version }} est disponible</strong>
      <p v-if="update.latest.notes" class="hint release-notes">{{ update.latest.notes }}</p>
      <div class="actions">
        <button type="button" class="primary" :disabled="busy" @click="install">
          {{ progress !== null ? `Téléchargement… ${progress} %` : 'Mettre à jour' }}
        </button>
      </div>
    </div>
    <div class="actions">
      <button type="button" :disabled="busy" @click="check">Rechercher une mise à jour</button>
      <button type="button" @click="changeServer">Changer de serveur</button>
    </div>
    <p v-if="msg" class="hint">{{ msg }}</p>
  </section>
</template>
