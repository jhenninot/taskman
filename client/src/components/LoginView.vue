<script setup>
import { ref } from 'vue';
import { api } from '../api.js';

const emit = defineEmits(['logged-in']);
const username = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    const { user } = await api.login(username.value.trim(), password.value);
    emit('logged-in', user);
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="login">
    <form class="card" @submit.prevent="submit">
      <img src="/icon.svg" alt="" width="64" height="64" />
      <h1>Taskman</h1>
      <label>
        Identifiant
        <input v-model="username" autocomplete="username" autocapitalize="none" required autofocus />
      </label>
      <label>
        Mot de passe
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">{{ busy ? 'Connexion…' : 'Se connecter' }}</button>
    </form>
  </main>
</template>
