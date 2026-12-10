import { api, getConfig, normalizeServer, originPattern } from './lib/api.js';
import { fillProjectSelect } from './lib/projects.js';

const $ = (id) => document.getElementById(id);

function message(text, kind) {
  $('msg').textContent = text;
  $('msg').className = `msg ${kind}`;
  $('msg').hidden = !text;
}

async function loadProjects(cfg, selected) {
  const [projects, clients] = await Promise.all([api(cfg, 'GET', '/projects'), api(cfg, 'GET', '/clients').catch(() => [])]);
  fillProjectSelect($('project'), projects, clients);
  if (selected && projects.some((p) => String(p.id) === String(selected))) $('project').value = String(selected);
}

async function init() {
  const cfg = await getConfig();
  $('server').value = cfg.server ?? '';
  $('token').value = cfg.token ?? '';
  if (!cfg.server || !cfg.token) return;
  try {
    const { user } = await api(cfg, 'GET', '/auth/me');
    await loadProjects(cfg, cfg.defaultProject);
    message(`✓ Connecté en tant que ${user.username}`, 'ok');
  } catch (err) {
    message(err.message, 'error');
  }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  message('', 'ok');
  const server = normalizeServer($('server').value);
  const token = $('token').value.trim();
  if (!server) return message('Adresse invalide : par ex. https://taskman.mondomaine.fr', 'error');
  $('server').value = server;
  $('save').disabled = true;
  try {
    // Access to the server only, asked when it is saved (it needs this click).
    const granted = await chrome.permissions.request({ origins: [originPattern(server)] });
    if (!granted) throw new Error('Sans cette autorisation, l\'extension ne peut pas joindre votre serveur.');
    const cfg = { server, token };
    const { user } = await api(cfg, 'GET', '/auth/me');
    const previous = await getConfig();
    const sameServer = previous.server === server;
    if (!sameServer) await loadProjects(cfg);
    await chrome.storage.local.set({
      server,
      token,
      defaultProject: $('project').value,
    });
    // A different server means different project ids; a new default project is proposed again.
    if (!sameServer || previous.defaultProject !== $('project').value) await chrome.storage.local.remove('lastProject');
    message(`✓ Connecté en tant que ${user.username}. Réglages enregistrés.`, 'ok');
  } catch (err) {
    message(err.message, 'error');
  } finally {
    $('save').disabled = false;
  }
});

$('forget').addEventListener('click', async () => {
  const { server } = await getConfig();
  await chrome.storage.local.clear();
  if (server) await chrome.permissions.remove({ origins: [originPattern(server)] }).catch(() => {});
  $('token').value = '';
  $('project').replaceChildren(new Option('Sans projet', ''));
  message('Extension déconnectée.', 'ok');
});

init();
