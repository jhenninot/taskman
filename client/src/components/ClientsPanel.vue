<script setup>
import { Pencil, Plus } from 'lucide-vue-next';
import { reactive, ref } from 'vue';
import { api } from '../api.js';
import { CLIENT_COLORS } from '../clients.js';

const props = defineProps({ clients: { type: Array, required: true } });
const emit = defineEmits(['close', 'change', 'error']);

const editing = ref(null); // null = list, {} = new client, client = edit
const form = reactive({});
const busy = ref(false);

function edit(client) {
  Object.assign(form, {
    name: client.name ?? '', color: client.color ?? CLIENT_COLORS[0], contact: client.contact ?? '',
    email: client.email ?? '', phone: client.phone ?? '', notes: client.notes ?? '', archived: client.archived ?? false,
  });
  editing.value = client;
}

async function run(fn) {
  busy.value = true;
  try {
    await fn();
    emit('change');
    editing.value = null;
  } catch (e) {
    emit('error', e.message);
  } finally {
    busy.value = false;
  }
}

const save = () => run(() => (editing.value.id
  ? api.updateClient(editing.value.id, { ...form, name: form.name.trim() })
  : api.createClient({ ...form, name: form.name.trim() })));

function remove() {
  const c = editing.value;
  const n = c.project_count;
  const msg = n ? `Supprimer le client « ${c.name} » ? Ses ${n} projet(s) sont conservés et passent « Sans client ».` : `Supprimer le client « ${c.name} » ?`;
  if (confirm(msg)) run(() => api.deleteClient(c.id));
}
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div v-if="!editing" class="dialog">
      <h2>Clients</h2>
      <ul v-if="props.clients.length" class="client-list">
        <li v-for="c in props.clients" :key="c.id">
          <button class="client-row" @click="edit(c)">
            <span class="client-main">
              <span class="pname"><i class="dot" :style="{ background: c.color }"></i><b>{{ c.name }}</b></span>
              <span v-if="c.archived" class="tag">archivé</span>
              <span class="spacer"></span>
              <span class="hint">{{ c.project_count }} projet{{ c.project_count > 1 ? 's' : '' }}</span>
              <Pencil :size="16" aria-hidden="true" />
            </span>
            <span v-if="c.contact || c.email || c.phone" class="hint">{{ [c.contact, c.email, c.phone].filter(Boolean).join(' · ') }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="hint">Aucun client pour l’instant. Crée un client, puis rattache-lui des projets depuis la fiche projet.</p>
      <div class="actions">
        <button type="button" class="with-icon" @click="edit({})"><Plus :size="18" aria-hidden="true" />Nouveau client</button>
        <span class="spacer"></span>
        <button type="button" @click="emit('close')">Fermer</button>
      </div>
    </div>

    <form v-else class="dialog" @submit.prevent="save">
      <h2>{{ editing.id ? 'Modifier le client' : 'Nouveau client' }}</h2>
      <label>Nom <input v-model="form.name" required autofocus maxlength="200" /></label>
      <div class="colors" role="radiogroup" aria-label="Couleur">
        <button
          v-for="c in CLIENT_COLORS" :key="c" type="button" class="swatch" :style="{ background: c }"
          :aria-checked="form.color === c" role="radio" :aria-label="c" @click="form.color = c"
        ></button>
      </div>
      <label>Contact <input v-model="form.contact" maxlength="200" autocomplete="off" /></label>
      <div class="two-cols">
        <label>Email <input v-model="form.email" type="email" maxlength="200" autocomplete="off" /></label>
        <label>Téléphone <input v-model="form.phone" type="tel" maxlength="50" autocomplete="off" /></label>
      </div>
      <label>Notes <textarea v-model="form.notes" rows="3"></textarea></label>
      <label v-if="editing.id" class="check"><input v-model="form.archived" type="checkbox" />Client archivé (replié dans le menu, masqué des filtres)</label>
      <div class="actions">
        <button v-if="editing.id" type="button" class="danger" :disabled="busy" @click="remove">Supprimer</button>
        <span class="spacer"></span>
        <button type="button" @click="editing = null">Retour</button>
        <button class="primary" :disabled="busy">Enregistrer</button>
      </div>
    </form>
  </div>
</template>
