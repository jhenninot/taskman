import { createApp } from 'vue';
import { registerSW } from 'virtual:pwa-register';
import App from './App.vue';
import { isNative } from './native.js';
import './style.css';

// The Android app always loads the live server: no service worker cache to go stale there.
if (isNative()) document.documentElement.classList.add('native');
else if ('serviceWorker' in navigator) registerSW({ immediate: true });

createApp(App).mount('#app');
