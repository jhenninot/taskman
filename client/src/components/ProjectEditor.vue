<script setup>
import { computed, nextTick, reactive, ref } from 'vue';
import { api } from '../api.js';
import { CLIENT_COLORS } from '../clients.js';
import StageList from './StageList.vue';

const COLORS = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#475569'];
const NEW = 'new';
const props = defineProps({
  project: { type: Object, required: true },
  clients: { type: Array, required: true },
});
const emit = defineEmits(['save', 'delete', 'close', 'stages', 'error', 'client-created']);
const form = reactive({
  name: props.project.name ?? '',
  color: props.project.color ?? COLORS[0],
  client: props.project.client_id ?? '',
});
const newClientName = ref('');
const newClientInput = ref(null);
const creating = ref(false);

// Archived clients stay selectable only when the project already belongs to one.
const choices = computed(() => props.clients.filter((c) => !c.archived || c.id === props.project.client_id));

async function onClientChange() {
  if (form.client !== NEW) return;
  await nextTick();
  newClientInput.value?.focus();
}

async function createClient() {
  const name = newClientName.value.trim();
  if (!name) return;
  creating.value = true;
  try {
    const color = CLIENT_COLORS[(props.clients.length + 1) % CLIENT_COLORS.length];
    const client = await api.createClient({ name, color });
    emit('client-created', client);
    form.client = client.id;
    newClientName.value = '';
  } catch (e) {
    emit('error', e.message);
  } finally {
    creating.value = false;
  }
}

function submit() {
  if (form.client === NEW) return createClient();
  emit('save', { name: form.name.trim(), color: form.color, client_id: form.client === '' ? null : form.client });
}
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <form class="dialog" @submit.prevent="submit">
      <h2>{{ project.id ? 'Modifier le projet' : 'Nouveau projet' }}</h2>
      <label>
        Nom
        <input v-model="form.name" required autofocus maxlength="200" />
      </label>
      <label>
        Client
        <select v-model="form.client" @change="onClientChange">
          <option value="">Aucun</option>
          <option v-for="c in choices" :key="c.id" :value="c.id">{{ c.name }}{{ c.archived ? ' (archivé)' : '' }}</option>
          <option :value="NEW">＋ Nouveau client…</option>
        </select>
      </label>
      <div v-if="form.client === NEW" class="new-client">
        <input ref="newClientInput" v-model="newClientName" placeholder="Nom du client" maxlength="200" aria-label="Nom du nouveau client" @keydown.enter.prevent="createClient" />
        <button type="button" class="primary" :disabled="creating || !newClientName.trim()" @click="createClient">Créer</button>
      </div>
      <div class="colors" role="radiogroup" aria-label="Couleur">
        <button
          v-for="c in COLORS" :key="c" type="button" class="swatch" :style="{ background: c }"
          :aria-checked="form.color === c" role="radio" :aria-label="c" @click="form.color = c"
        ></button>
      </div>
      <StageList v-if="project.id" :project="project" @change="emit('stages', $event)" @error="emit('error', $event)" />
      <p v-else class="hint">Le projet démarre avec les étapes Todo, En cours et Terminé ; tu pourras ajouter, renommer ou réordonner les étapes intermédiaires après sa création.</p>
      <div class="actions">
        <button v-if="project.id" type="button" class="danger" @click="emit('delete')">Supprimer</button>
        <span class="spacer"></span>
        <button type="button" @click="emit('close')">Annuler</button>
        <button class="primary" :disabled="form.client === NEW">Enregistrer</button>
      </div>
    </form>
  </div>
</template>
