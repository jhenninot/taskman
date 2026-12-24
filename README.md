# Taskman

Gestionnaire de tâches auto-hébergé : projets, tâches avec échéance, rappels par notification push, installable comme application (PWA) sur téléphone et ordinateur.

- **Serveur** : Node 22 + Express 5, base SQLite (un fichier dans `/data`)
- **Interface** : Vue 3 + Vite, PWA (service worker, manifest, mode hors ligne pour l'interface)
- **Sécurité** : connexion par identifiant + mot de passe (bcrypt), session dans un cookie `HttpOnly` / `SameSite=Strict`, limitation des tentatives de connexion
- **Tableau de bord** : page d'accueil avec deux vues (bouton en haut) : *Synthèse* (compteurs retard / aujourd'hui / 7 jours / hors projet, tâches à traiter, une carte par projet avec avancement par étape) et *Agenda* (anneaux d'avancement par projet, toutes les tâches groupées par échéance, filtre projets / hors projet).
- **Kanban** : chaque projet a une vue Liste et une vue Kanban (glisser-déposer, appui long sur mobile). Étapes Todo et Terminé fixes, étapes intermédiaires réglables dans « Modifier le projet ». Supprimer une étape envoie ses tâches dans l'étape précédente.
- **Fiche d'une tâche** : une tâche s'ouvre en lecture, avec les liens cliquables (nouvel onglet), les pièces jointes et un bouton Terminer / Rouvrir. Le bouton **Modifier** passe à l'éditeur ; Annuler ou Échap reviennent à la lecture.
- **Déplacer vers un projet** : sur tous les écrans, une tâche se glisse sur un projet du menu, ou sur une carte ou pastille projet du tableau de bord. Sur mobile, appui long puis glisser sur la barre de projets qui apparaît en bas. Le bouton « Déplacer vers… » de la fiche fait de même. La tâche arrive dans Todo (Terminé si elle est terminée), et le bandeau propose **Annuler**.
- **Tâches** : notes en texte enrichi (gras, italique, titres, listes, citations, liens), assainies côté serveur, et un champ **Lien** (adresse http(s)) affiché en pastille cliquable sur la liste, le Kanban et le tableau de bord, avec la clé du ticket pour les liens Jira (`…/browse/ABC-123`).
- **Pièces jointes** : fichiers joints aux tâches (bouton Ajouter, glisser-déposer sur la fiche ou directement sur une carte / ligne de tâche, Ctrl+V pour coller une capture, Photo sur mobile). Une même pièce peut être liée à plusieurs tâches. Le menu **Pièces jointes** est la bibliothèque : recherche (nom du fichier ou de la tâche), filtres type / client / projet / non liées / doublons, tri, sélection multiple (bouton Sélectionner, Ctrl+clic, Maj+clic) pour lier, retirer des tâches, télécharger en zip ou supprimer en lot, fusion des doublons (même contenu : la copie la plus ancienne garde toutes les tâches), aperçu (images, PDF, texte), ouvrir, télécharger, renommer, lier à une autre tâche, supprimer. Retirer une pièce d'une tâche, ou supprimer la tâche, la laisse dans la bibliothèque (« Non liée »). Un trombone indique le nombre de pièces sur les tâches.
- **Rappels** : Web Push (VAPID). Le serveur vérifie les échéances toutes les 30 s et prévient tous les appareils abonnés, même appli fermée. Une échéance est un jour (sans heure) ; le rappel sonne ce jour-là à l'heure choisie (8 h à 22 h par pas de 2 h, 8 h par défaut, ou aucun).

## Déploiement avec Docker

```bash
cp .env.example .env      # puis renseigner ADMIN_USER, ADMIN_PASSWORD, PUBLIC_URL
docker compose up -d --build
```

L'appli écoute sur le port 3000. Le premier compte est créé au premier démarrage à partir de `ADMIN_USER` / `ADMIN_PASSWORD` (8 caractères minimum). Ces variables sont ignorées ensuite : le mot de passe se change dans **Réglages**.

Les données (base SQLite, clés VAPID générées automatiquement, pièces jointes dans `/data/attachments`) sont dans le volume `taskman-data`. Pour sauvegarder : copier tout le volume `/data` (la base seule ne contient pas les fichiers joints).

Taille maximale d'une pièce jointe : 25 Mo par défaut, réglable avec `ATTACHMENT_MAX_MB`. Nginx Proxy Manager accepte jusqu'à 2 Go par requête par défaut ; si vous l'avez réduit (`client_max_body_size`), gardez-le au-dessus de cette limite. Seuls les images, PDF et fichiers texte s'affichent dans l'appli ; les autres types sont toujours téléchargés.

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

## Connecteur Claude (MCP)

Taskman expose un serveur **MCP** (HTTP streamable, sans état) sur `/mcp`, pour que Claude gère vos tâches, projets, étapes Kanban et clients.

1. Dans l'appli : **Réglages › Connecteur Claude (MCP) › Générer un jeton**. L'URL complète du connecteur (`https://taskman.mondomaine.fr/mcp/tm_…`) s'affiche une seule fois : copiez-la.
2. Sur claude.ai : **Paramètres › Connecteurs › Ajouter un connecteur personnalisé**, coller l'URL. Le connecteur est ensuite disponible sur le web, le mobile et Claude Desktop.
3. Claude Code : `claude mcp add --transport http taskman https://taskman.mondomaine.fr/mcp --header "Authorization: Bearer tm_…"`

Le jeton est lié au compte qui l'a généré : Claude voit et modifie uniquement les données de ce compte. Seule son empreinte SHA-256 est stockée. Il se révoque dans les mêmes Réglages, et la date de dernière utilisation y est affichée. **L'URL contient le jeton : ne la partagez pas.** Aucun réglage n'est nécessaire dans Nginx Proxy Manager, `/mcp` passe par le même hôte que l'appli.

| Domaine | Outils |
| --- | --- |
| Lecture | `get_overview` (retard, aujourd'hui, 7 jours), `list_tasks` (filtres projet, client, étape, statut, échéance, texte), `get_task`, `list_projects`, `list_clients` |
| Tâches | `create_task`, `update_task`, `complete_task`, `delete_task` |
| Projets et Kanban | `create_project`, `update_project`, `delete_project`, `add_stage`, `rename_stage`, `reorder_stages`, `delete_stage` |
| Clients | `create_client`, `update_client`, `delete_client` |

Les échéances s'échangent en jours (`AAAA-MM-JJ`) et le rappel en heure du jour (`reminder_hour`, 8 à 22), les notes en Markdown (converties en HTML assaini). Les outils de suppression sont annotés comme destructifs, donc Claude demande confirmation. Les outils appellent l'API REST de l'appli en interne : mêmes règles de validation, d'étapes et de rappels que l'interface.

## Application Android

Le dossier `mobile/` contient une application Android (Capacitor) qui charge votre serveur Taskman
et ajoute :

- des **rappels exacts programmés sur le téléphone** (alarmes Android), qui sonnent même en veille
  ou hors connexion ; l'appli se resynchronise toutes les 15 minutes et après chaque modification ;
- un **widget « Aujourd'hui »** (tâches du jour et en retard, bouton +) ;
- **Partager → Taskman** depuis n'importe quelle appli : le lien partagé (ticket Jira…) devient une nouvelle tâche ;
- la **mise à jour intégrée** : l'appli vérifie les GitHub Releases toutes les 6 h, notifie une nouvelle
  version et l'installe depuis Réglages › Application Android.

### Installation

1. Sur le téléphone, ouvrez Taskman dans le navigateur : une bannière (et Réglages) propose
   « Installer » l'APK. Elle est aussi sur la page Releases du dépôt (tags `app-vX.Y.Z`).
2. Autorisez l'installation depuis le navigateur quand Android le demande.
3. Au premier lancement, indiquez l'adresse du serveur (ex. `https://taskman.mondomaine.fr`), connectez-vous,
   puis autorisez les notifications. Pour la mise à jour intégrée, Android demandera une fois
   d'autoriser Taskman à installer des applications.

Les rappels Web Push restent actifs pour le navigateur : désactivez-les sur le téléphone s'ils font doublon.

### Publier une nouvelle version

GitHub › Actions › **Android** › *Run workflow*, version `X.Y.Z` (ou pousser un tag `app-vX.Y.Z`).
Le workflow construit l'APK signée et crée la release ; les téléphones sont notifiés dans les 6 heures.
Une APK n'est nécessaire que si le code Android change : l'interface vient toujours du serveur.

La clé de signature `mobile/android/taskman-release.jks` est volontairement dans le dépôt (aucun secret à gérer).
Pour passer à une clé privée, définir `TASKMAN_KEYSTORE`, `TASKMAN_KEYSTORE_PASSWORD` et `TASKMAN_KEY_ALIAS`
dans le workflow (une réinstallation de l'appli sera alors nécessaire une fois).

## Extension Chrome

Le dossier `extension/` contient une extension Chrome (Manifest V3) pour ajouter la page ouverte à Taskman :

- **bouton de l'extension** : onglet *Nouvelle tâche* (titre de la page, lien, texte sélectionné dans les notes, projet, étape, échéance, rappel) ou *Tâche existante* (recherche dans les tâches ouvertes) ;
- **clic droit** sur une page, un lien ou une sélection : sous-menu Taskman.

Ajouter une page à une tâche existante remplit son champ Lien s'il est vide ; sinon la page est ajoutée à la liste « Liens » en fin de notes.

### Installation

1. Taskman › Réglages › **Extension Chrome** : téléchargez le zip et décompressez-le dans un dossier que vous garderez.
2. `chrome://extensions` › **Mode développeur** › **Charger l'extension non empaquetée** › dossier `taskman-extension`.
3. Dans Réglages › Extension Chrome, **Générer un jeton pour l'extension**, puis collez l'adresse et le jeton dans les réglages de l'extension (ouverts à l'installation, ou ⚙ dans le popup). Chrome demande l'accès à l'adresse du serveur, et à elle seule.

Pour mettre à jour : remplacez le contenu du dossier, puis ↻ sur la carte de l'extension dans `chrome://extensions`. Pour couper l'accès : révoquez le jeton dans Réglages.

### Publier une nouvelle version

GitHub › Actions › **Extension Chrome** › *Run workflow*, avec la version (ex. `1.1.0`) : le zip est publié dans une release `ext-v1.1.0`. Chaque push qui modifie `extension/` produit aussi le zip en artefact du workflow.

## Emails Outlook

Glissez un email dans Taskman (ordinateur) :

- sur la zone **Créer une tâche** (en bas de l'écran pendant le glisser) : l'objet devient le titre, le corps passe dans les notes avec un en-tête De / À / Date / Objet, et chaque pièce jointe peut être reprise ou non (les images de signature sont décochées). L'email d'origine peut aussi être gardé en pièce jointe ;
- sur une **tâche** (carte Kanban, ligne de liste ou du tableau de bord) ou sur la zone **Joindre à une tâche** : l'email est ajouté en pièce jointe, avec ses pièces jointes si vous les cochez.

Selon la version d'Outlook :

- **Outlook classique (Windows)** : glisser directement l'email vers Chrome ou Edge (fichier `.msg`). Taskman demande une copie, l'email reste dans Outlook ;
- **nouvel Outlook / Outlook sur le web** : le glisser direct vers une page web n'est pas possible (limite de Microsoft). Glissez d'abord l'email sur le bureau (fichier `.eml`), ou *… › Enregistrer sous*, puis déposez le fichier dans Taskman.

Les images du message (bannières, icônes) sont gardées dans les notes. Un email joint (`.msg`/`.eml`) s'ouvre dans l'appli : en-tête, corps et pièces jointes, sans script ni image externe ; « Ouvrir » le télécharge pour Outlook.

Dans l'éditeur de notes, le bouton **Image** (ou coller / glisser une image dans le texte) ajoute une image ; elle est enregistrée comme pièce jointe de la tâche.

Les fichiers `.eml` d'autres messageries (Thunderbird, Apple Mail…) fonctionnent aussi. La taille maximale est celle des pièces jointes (`ATTACHMENT_MAX_MB`).

## Mes tâches dans Outlook (abonnement iCal)

Réglages › **Mes tâches dans Outlook** crée une adresse secrète `https://…/ical/tf_….ics` qui publie les tâches
non terminées ayant une échéance : un événement « journée entière » marqué libre par tâche, sans alarme
(les tâches en retard depuis moins de 90 jours apparaissent aujourd'hui). Dans Outlook classique :
Fichier › Paramètres du compte › Calendriers Internet › Nouveau. L'adresse peut être changée ou supprimée.
Lecture seule : Outlook relit l'adresse à son rythme (environ toutes les heures).

## Variables d'environnement

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ADMIN_USER`, `ADMIN_PASSWORD` | — | Premier compte (créé seulement si la base est vide) |
| `PUBLIC_URL` | — | URL publique HTTPS, sert de contact VAPID |
| `DEFAULT_REMINDER_HOUR` | `8` | Heure du rappel par défaut, le jour de l'échéance |
| `CALENDAR_SYNC_MINUTES` | `15` | Intervalle de relecture des agendas iCal (Réglages › Agendas) |
| `CALENDAR_TZ` | `Europe/Paris` | Fuseau des heures « flottantes » des agendas iCal |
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

Toutes les routes sauf `/api/health` et `/api/auth/login` demandent une session, ou un jeton API en en-tête `Authorization: Bearer tm_…`.

- `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` · `POST /api/auth/password`
- `GET|POST /api/projects` · `PATCH|DELETE /api/projects/:id`
- `GET|POST /api/projects/:id/stages` · `PUT /api/projects/:id/stages/order` (`{ ids }` des étapes intermédiaires) · `PATCH|DELETE /api/projects/:id/stages/:stageId`
- `GET /api/tasks?project_id=<id|none>&done=<0|1>&q=<texte>&limit=<n>` · `POST /api/tasks` · `POST /api/tasks/:id/links` (`{ url, title }` : remplit le Lien s'il est vide, sinon ajoute la page sous « Liens » en fin de notes) · `GET|PATCH|DELETE /api/tasks/:id` (`stage_id`, `position` pour le Kanban ; `done` reste synchronisé avec l'étape Terminé)
- `POST /api/email-import` (fichier `.msg`/`.eml` brut, en-tête `X-Filename`) → titre, notes, pièces jointes et `token` valable 30 min · `POST /api/email-import/:token/attach` (`{ task_id, attachments: [index], original }`) · `DELETE /api/email-import/:token` · `GET /api/attachments/:id/email` (aperçu d'un email joint) · `GET /api/attachments/:id/email/parts/:index`
- `GET /api/app/android` · `GET /api/app/android.apk` · `GET /api/app/extension` · `GET /api/app/extension.zip` (dernières versions publiées sur GitHub)
- `GET|POST /api/tokens` · `DELETE /api/tokens/:id` (jetons API, session obligatoire)
- `GET /api/push/public-key` · `POST /api/push/subscribe` · `POST /api/push/unsubscribe` · `POST /api/push/test`
