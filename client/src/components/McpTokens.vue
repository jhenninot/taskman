<script setup>
import { Check, Copy, KeyRound, Trash2 } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { api } from '../api.js';

const tokens = ref([]);
const name = ref('Claude');
const created = ref(null); // { name, url } shown once, right after generation
const copied = ref(false);
const copiedCmd = ref(false);
const msg = ref('');
const error = ref(false);

const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const when = (iso) => (iso ? fmt.format(new Date(iso)) : 'jamais');

async function load() {
  tokens.value = await api.tokens();
}
onMounted(() => load().catch((e) => { error.value = true; msg.value = e.message; }));

async function generate() {
  msg.value = '';
  copied.value = false;
  try {
    const t = await api.createToken(name.value);
    const base = `${window.location.origin}/mcp`;
    created.value = {
      name: t.name,
      url: `${base}/${t.token}`,
      cmd: `claude mcp add --transport http taskman ${base} --header "Authorization: Bearer ${t.token}"`,
    };
    copiedCmd.value = false;
    await load();
  } catch (e) {
    error.value = true;
    msg.value = e.message;
  }
}

async function copy() {
  await navigator.clipboard.writeText(created.value.url);
  copied.value = true;
}

async function copyCmd() {
  await navigator.clipboard.writeText(created.value.cmd);
  copiedCmd.value = true;
}

async function revoke(t) {
  if (!window.confirm(`Révoquer le jeton « ${t.name} » ? Le connecteur qui l’utilise cessera de fonctionner.`)) return;
  await api.revokeToken(t.id);
  if (created.value?.name === t.name) created.value = null;
  await load();
}
</script>

<template>
  <section>
    <h3>Connecteur Claude (MCP)</h3>
    <p class="hint">
      Permet à Claude de consulter et gérer vos tâches, projets et clients. Générez un jeton : l’URL du connecteur
      et la marche à suivre s’affichent. Claude agit avec votre compte ; l’URL contient le jeton, gardez-la secrète.
    </p>
    <form class="token-form" @submit.prevent="generate">
      <input v-model="name" maxlength="100" placeholder="Nom du jeton (ex. Claude)" required />
      <button class="primary"><KeyRound :size="16" /> Générer un jeton</button>
    </form>
    <div v-if="created" class="token-created">
      <p class="hint">URL du connecteur « {{ created.name }} ». Elle ne sera plus affichée ensuite.</p>
      <div class="token-url">
        <code>{{ created.url }}</code>
        <button type="button" :title="copied ? 'Copié' : 'Copier'" @click="copy">
          <Check v-if="copied" :size="16" /><Copy v-else :size="16" />
        </button>
      </div>
      <div class="howto">
        <h4>Ajouter le connecteur dans Claude (web, Desktop, mobile)</h4>
        <ol>
          <li>Copiez l’URL ci-dessus.</li>
          <li>Sur <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">claude.ai › Paramètres › Connecteurs</a>,
            cliquez sur <strong>Ajouter un connecteur personnalisé</strong>.</li>
          <li>Nom : <strong>Taskman</strong>. URL du serveur MCP distant : collez l’URL. Laissez les paramètres avancés (OAuth) vides, puis <strong>Ajouter</strong>.</li>
          <li>Dans une conversation, activez Taskman via le bouton <strong>+</strong> › Connecteurs. Le connecteur est aussi disponible dans Claude Desktop et sur mobile.</li>
          <li>Essayez : « Qu’est-ce que j’ai à faire aujourd’hui ? » ou « Ajoute une tâche “Relancer Paul” pour vendredi 10 h dans le projet Site vitrine ».</li>
        </ol>
        <h4>Claude Code</h4>
        <div class="token-url">
          <code>{{ created.cmd }}</code>
          <button type="button" :title="copiedCmd ? 'Copié' : 'Copier'" @click="copyCmd">
            <Check v-if="copiedCmd" :size="16" /><Copy v-else :size="16" />
          </button>
        </div>
        <p class="hint">Pour couper l’accès, révoquez le jeton ci-dessous, puis retirez le connecteur dans Claude.</p>
      </div>
    </div>
    <p v-if="msg" :class="error ? 'error' : 'hint'">{{ msg }}</p>
    <ul v-if="tokens.length" class="token-list">
      <li v-for="t in tokens" :key="t.id">
        <span><strong>{{ t.name }}</strong> <span class="hint">…{{ t.hint }}</span></span>
        <span class="hint">créé le {{ when(t.created_at) }} · dernière utilisation : {{ when(t.last_used_at) }}</span>
        <button type="button" class="danger" title="Révoquer" @click="revoke(t)"><Trash2 :size="16" /></button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.token-form { display: flex; gap: .5rem; }
.token-form input { flex: 1; min-width: 0; }
.token-form button { display: inline-flex; align-items: center; gap: .35rem; white-space: nowrap; }
.token-created { margin-top: .6rem; }
.token-url { display: flex; gap: .4rem; align-items: center; }
.token-url code { flex: 1; min-width: 0; overflow-wrap: anywhere; background: var(--bg); border-radius: 6px; padding: .4rem .5rem; font-size: .8rem; }
.howto { margin-top: .8rem; padding: .6rem .8rem; border: 1px solid var(--border); border-radius: 8px; font-size: .9rem; }
.howto h4 { margin: .3rem 0 .4rem; font-size: .92rem; }
.howto ol { margin: 0 0 .6rem; padding-left: 1.2rem; display: grid; gap: .3rem; }
.token-list { list-style: none; padding: 0; margin: .6rem 0 0; display: grid; gap: .4rem; }
.token-list li { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: .5rem; }
.token-list li > .hint { grid-column: 1; }
.token-list li > button { grid-row: 1 / span 2; grid-column: 2; }
</style>
