<script setup>
import { reactive } from 'vue';
import StageList from './StageList.vue';

const COLORS = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#475569'];
const props = defineProps({ project: { type: Object, required: true } });
const emit = defineEmits(['save', 'delete', 'close', 'stages', 'error']);
const form = reactive({ name: props.project.name ?? '', color: props.project.color ?? COLORS[0] });
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <form class="dialog" @submit.prevent="emit('save', { name: form.name.trim(), color: form.color })">
      <h2>{{ project.id ? 'Modifier le projet' : 'Nouveau projet' }}</h2>
      <label>
        Nom
        <input v-model="form.name" required autofocus maxlength="200" />
      </label>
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
        <button class="primary">Enregistrer</button>
      </div>
    </form>
  </div>
</template>
