<script setup>
import { Check, Copy, KeyRound } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { api } from '../api.js';

const emit = defineEmits(['token-created']);

const release = ref(null);
const server = window.location.origin;
const token = ref('');
const copied = ref('');
const msg = ref('');

onMounted(async () => {
  release.value = await api.extensionRelease().catch(() => null);
});

async function generate() {
  msg.value = '';
  try {
    token.value = (await api.createToken('Extension Chrome')).token;
    emit('token-created');
  } catch (e) {
    msg.value = e.message;
  }
}

async function copy(what, value) {
  await navigator.clipboard.writeText(value);
  copied.value = what;
}
</script>

<template>
  <section>
    <h3>Extension Chrome</h3>
    <p class="hint">
      Depuis n’importe quelle page web, créez une tâche avec son lien et le texte sélectionné, ou ajoutez la page
      à une tâche existante (bouton de l’extension ou clic droit).
    </p>
    <ol class="steps">
      <li v-if="release">
        <a :href="'/api/app/extension.zip'">Téléchargez l’extension (version {{ release.version }})</a> et décompressez le zip dans un dossier que vous garderez.
      </li>
      <li v-else>Téléchargez le zip de l’extension depuis les
        <a href="https://github.com/jhenninot/taskman/releases" target="_blank" rel="noopener">versions publiées sur GitHub</a>, puis décompressez-le.</li>
      <li>Dans Chrome, ouvrez <code>chrome://extensions</code>, activez le <strong>Mode développeur</strong>, puis
        <strong>Charger l’extension non empaquetée</strong> et choisissez ce dossier.</li>
      <li>Générez un jeton ci-dessous, puis collez l’adresse et le jeton dans les réglages de l’extension (ils s’ouvrent à l’installation).</li>
    </ol>
    <div class="actions">
      <button type="button" class="primary" @click="generate"><KeyRound :size="16" /> Générer un jeton pour l’extension</button>
    </div>
    <div v-if="token" class="ext-token">
      <p class="hint">Le jeton ne sera plus affiché ensuite.</p>
      <label>Adresse du serveur</label>
      <div class="token-url">
        <code>{{ server }}</code>
        <button type="button" :title="copied === 'server' ? 'Copié' : 'Copier'" @click="copy('server', server)">
          <Check v-if="copied === 'server'" :size="16" /><Copy v-else :size="16" />
        </button>
      </div>
      <label>Jeton API</label>
      <div class="token-url">
        <code>{{ token }}</code>
        <button type="button" :title="copied === 'token' ? 'Copié' : 'Copier'" @click="copy('token', token)">
          <Check v-if="copied === 'token'" :size="16" /><Copy v-else :size="16" />
        </button>
      </div>
    </div>
    <p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>

<style scoped>
.steps { margin: .4rem 0 .6rem; padding-left: 1.2rem; display: grid; gap: .3rem; font-size: .9rem; }
.actions button { display: inline-flex; align-items: center; gap: .35rem; }
.ext-token { margin-top: .6rem; display: grid; gap: .3rem; }
.ext-token label { font-size: .8rem; color: var(--muted); }
.token-url { display: flex; gap: .4rem; align-items: center; }
.token-url code { flex: 1; min-width: 0; overflow-wrap: anywhere; background: var(--bg); border-radius: 6px; padding: .4rem .5rem; font-size: .8rem; }
</style>
