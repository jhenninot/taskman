<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api.js';
import AndroidAppPanel from './AndroidAppPanel.vue';
import CalendarsPanel from './CalendarsPanel.vue';
import ChromeExtensionPanel from './ChromeExtensionPanel.vue';
import McpTokens from './McpTokens.vue';
import TaskFeedPanel from './TaskFeedPanel.vue';
import { ANDROID_APK_URL, isAndroidBrowser, isNative } from '../native.js';
import { currentSubscription, disablePush, enablePush, pushSupport } from '../push.js';

const props = defineProps({
  user: { type: Object, required: true },
  section: { type: String, default: '' },
});
const emit = defineEmits(['close', 'logout', 'clients', 'updated', 'calendars']);
const native = isNative();
const tokensKey = ref(0); // re-mounts the token list after the extension made one
const androidRelease = ref(null);

const support = pushSupport();
const pushOn = ref(false);
const pushMsg = ref('');
const busy = ref(false);

const current = ref('');
const next = ref('');
const pwdMsg = ref('');
const pwdError = ref(false);

onMounted(async () => {
  if (isAndroidBrowser()) androidRelease.value = await api.androidRelease().catch(() => null);
  pushOn.value = Boolean(await currentSubscription().catch(() => null));
});

async function togglePush() {
  busy.value = true;
  pushMsg.value = '';
  try {
    if (pushOn.value) {
      await disablePush();
      pushOn.value = false;
      pushMsg.value = 'Notifications désactivées sur cet appareil.';
    } else {
      await enablePush();
      pushOn.value = true;
      pushMsg.value = 'Notifications activées sur cet appareil.';
    }
  } catch (e) {
    pushMsg.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function testPush() {
  try {
    const { delivered } = await api.pushTest();
    pushMsg.value = delivered ? `Notification envoyée à ${delivered} appareil(s).` : 'Aucun appareil abonné.';
  } catch (e) {
    pushMsg.value = e.message;
  }
}

async function changePassword() {
  pwdMsg.value = '';
  try {
    await api.changePassword(current.value, next.value);
    current.value = next.value = '';
    pwdError.value = false;
    pwdMsg.value = 'Mot de passe modifié. Les autres appareils sont déconnectés.';
  } catch (e) {
    pwdError.value = true;
    pwdMsg.value = e.message;
  }
}
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div class="dialog">
      <h2>Réglages</h2>
      <AndroidAppPanel v-if="native" :focus="props.section === 'app'" @updated="emit('updated', $event)" />
      <section v-else>
        <h3>Notifications</h3>
        <p v-if="!support.ok" class="hint">{{ support.reason }}</p>
        <template v-else>
          <p class="hint">Recevez un rappel le jour de l’échéance de vos tâches, à l’heure choisie, même appli fermée.</p>
          <div class="actions">
            <button type="button" :class="pushOn ? '' : 'primary'" :disabled="busy" @click="togglePush">
              {{ pushOn ? 'Désactiver sur cet appareil' : 'Activer sur cet appareil' }}
            </button>
            <button v-if="pushOn" type="button" @click="testPush">Envoyer un test</button>
          </div>
        </template>
        <p v-if="pushMsg" class="hint">{{ pushMsg }}</p>
      </section>
      <section v-if="androidRelease">
        <h3>Application Android</h3>
        <p class="hint">
          Rappels à l’heure exacte même téléphone en veille, widget « Aujourd’hui » et partage d’un lien vers une tâche.
          Android demandera d’autoriser l’installation depuis votre navigateur.
        </p>
        <div class="actions">
          <a class="button primary" :href="ANDROID_APK_URL">Télécharger l’APK (version {{ androidRelease.version }})</a>
        </div>
      </section>
      <section>
        <h3>Clients</h3>
        <p class="hint">Les projets peuvent être rattachés à un client : nom, coordonnées et notes.</p>
        <div class="actions"><button type="button" @click="emit('clients')">Gérer les clients</button></div>
      </section>
      <CalendarsPanel @changed="emit('calendars')" />
      <TaskFeedPanel />
      <ChromeExtensionPanel v-if="!native" @token-created="tokensKey++" />
      <McpTokens :key="tokensKey" />
      <section>
        <h3>Mot de passe</h3>
        <form @submit.prevent="changePassword">
          <input type="text" autocomplete="username" :value="props.user.username" hidden />
          <label>Actuel <input v-model="current" type="password" autocomplete="current-password" required /></label>
          <label>Nouveau (8 caractères min.) <input v-model="next" type="password" autocomplete="new-password" minlength="8" required /></label>
          <p v-if="pwdMsg" :class="pwdError ? 'error' : 'hint'">{{ pwdMsg }}</p>
          <button class="primary">Changer le mot de passe</button>
        </form>
      </section>
      <div class="actions">
        <span class="hint">Connecté : {{ props.user.username }}</span>
        <span class="spacer"></span>
        <button type="button" class="danger" @click="emit('logout')">Se déconnecter</button>
        <button type="button" @click="emit('close')">Fermer</button>
      </div>
    </div>
  </div>
</template>
