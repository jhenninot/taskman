import { createApp } from 'vue';
import { registerSW } from 'virtual:pwa-register';
import App from './App.vue';
import './style.css';

if ('serviceWorker' in navigator) registerSW({ immediate: true });

createApp(App).mount('#app');
