# Taskman

Gestionnaire de tâches auto-hébergé : projets, tâches avec échéance, rappels par notification push, installable comme application (PWA) sur téléphone et ordinateur.

- **Serveur** : Node 22 + Express 5, base SQLite (un fichier dans `/data`)
- **Interface** : Vue 3 + Vite, PWA (service worker, manifest, mode hors ligne pour l'interface)
- **Sécurité** : connexion par identifiant + mot de passe (bcrypt), session dans un cookie `HttpOnly` / `SameSite=Strict`, limitation des tentatives de connexion
- **Tableau de bord** : page d'accueil avec deux vues (bouton en haut) : *Synthèse* (compteurs retard / aujourd'hui / 7 jours / hors projet, tâches à traiter, une carte par projet avec avancement par étape) et *Agenda* (anneaux d'avancement par projet, toutes les tâches groupées par échéance, filtre projets / hors projet).
- **Kanban** : chaque projet a une vue Liste et une vue Kanban (glisser-déposer, appui long sur mobile). Étapes Todo et Terminé fixes, étapes intermédiaires réglables dans « Modifier le projet ». Supprimer une étape envoie ses tâches dans l'étape précédente.
- **Tâches** : notes en texte enrichi (gras, italique, titres, listes, citations, liens), assainies côté serveur, et un champ **Lien** (adresse http(s)) affiché en pastille cliquable sur la liste, le Kanban et le tableau de bord, avec la clé du ticket pour les liens Jira (`…/browse/ABC-123`).
- **Rappels** : Web Push (VAPID). Le serveur vérifie les échéances toutes les 30 s et prévient tous les appareils abonnés, même appli fermée. Par défaut : 1 h avant l'échéance (modifiable par tâche).

## Déploiement avec Docker

```bash
cp .env.example .env      # puis renseigner ADMIN_USER, ADMIN_PASSWORD, PUBLIC_URL
docker compose up -d --build
```

L'appli écoute sur le port 3000. Le premier compte est créé au premier démarrage à partir de `ADMIN_USER` / `ADMIN_PASSWORD` (8 caractères minimum). Ces variables sont ignorées ensuite : le mot de passe se change dans **Réglages**.

Les données (base SQLite, clés VAPID générées automatiquement) sont dans le volume `taskman-data`. Pour sauvegarder : copier `/data/taskman.db` (ou le volume).

### Derrière Nginx Proxy Manager (obligatoire pour les notifications)

Le Web Push et l'installation en PWA exigent **HTTPS**.

1. Dans NPM, créer un *Proxy Host* `taskman.mondomaine.fr` → `http://<ip-du-serveur-docker>:3000`.
2. Onglet SSL : certificat Let's Encrypt, cocher *Force SSL*.
3. Mettre `PUBLIC_URL=https://taskman.mondomaine.fr` dans `.env`.

L'appli fait confiance au premier proxy (`X-Forwarded-Proto`), ce qui active automatiquement le cookie `Secure` en HTTPS.

### Activer les notifications

Dans l'appli : **Réglages → Activer sur cet appareil**, puis **Envoyer un test**. À faire sur chaque appareil.

- **Android / ordinateur** : fonctionne dans Chrome, Edge, Firefox. Pour une vraie appli, menu du navigateur → *Installer l'application*.
- **iPhone / iPad (iOS 16.4+)** : ouvrir le site dans Safari → Partager → *Sur l'écran d'accueil*, puis ouvrir Taskman depuis l'icône et activer les notifications. Elles ne marchent pas dans un onglet Safari classique.

## Variables d'environnement

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ADMIN_USER`, `ADMIN_PASSWORD` | — | Premier compte (créé seulement si la base est vide) |
| `PUBLIC_URL` | — | URL publique HTTPS, sert de contact VAPID |
| `DEFAULT_REMINDER_MINUTES` | `60` | Rappel par défaut avant l'échéance |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | générées | Clés Web Push fixes (sinon générées une fois et stockées en base) |
| `VAPID_SUBJECT` | `PUBLIC_URL` | Contact VAPID (`mailto:` ou `https:`) |
| `COOKIE_SECURE` | `auto` | `auto`, `true` ou `false` |
| `REMINDER_INTERVAL_SECONDS` | `30` | Fréquence de vérification des rappels |
| `TZ` | `Europe/Paris` | Fuseau utilisé dans le texte des notifications |
| `PORT` | `3000` | Port HTTP |

## Développement

```bash
npm install && npm --prefix client install
ADMIN_USER=julien ADMIN_PASSWORD=motdepasse-dev npm run dev   # API sur :3000
npm --prefix client run dev                                   # interface sur :5173 (proxy /api)
npm test                                                      # tests de l'API (node --test)
```

## API

Toutes les routes sauf `/api/health` et `/api/auth/login` demandent une session.

- `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` · `POST /api/auth/password`
- `GET|POST /api/projects` · `PATCH|DELETE /api/projects/:id`
- `GET|POST /api/projects/:id/stages` · `PUT /api/projects/:id/stages/order` (`{ ids }` des étapes intermédiaires) · `PATCH|DELETE /api/projects/:id/stages/:stageId`
- `GET /api/tasks?project_id=<id|none>&done=<0|1>` · `POST /api/tasks` · `GET|PATCH|DELETE /api/tasks/:id` (`stage_id`, `position` pour le Kanban ; `done` reste synchronisé avec l'étape Terminé)
- `GET /api/push/public-key` · `POST /api/push/subscribe` · `POST /api/push/unsubscribe` · `POST /api/push/test`
