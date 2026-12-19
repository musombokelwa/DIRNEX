# Documentation Technique & Fonctionnelle — DIRNEX

**DIRNEX (Building & Development)** est une application web complète dédiée à une entreprise de construction, génie civil, architecture, rénovation et services techniques (électricité et plomberie), basée à Lubumbashi (RDC).

Le système réunit dans une architecture autonome sans dépendance externe côté serveur (100 % Python standard + SQLite + HTML/CSS/JS natif) :
- un **site vitrine public dynamique** (7 pages),
- un **Back-office d'administration complet (`DIRNEX ADMIN`)** avec CMS universel, gestion de contenu, suivi analytique en temps réel, gestion des devis et corbeille,
- une **API REST** et un **serveur HTTP statique optimisé**,
- une **base de données relationnelle SQLite** persistante,
- une **passerelle d'envoi d'e-mails SMTP**.

---

## 1. Architecture générale du système

Le projet est organisé en trois dossiers distincts assurant une séparation nette des responsabilités :

```text
DIRNEX/
├── README.md
├── DOCUMENTATION.md
├── backend/
│   ├── server.py                  # Serveur HTTP multithread, fichiers statiques (Gzip/Cache) & API REST
│   └── mailer.py                  # Passerelle SMTP (notifications devis & réponses clients)
├── database/
│   ├── schema.sql                 # Schéma relationnel SQLite (15 tables + index)
│   ├── seed.sql                   # Jeu de données initiales (CMS, services, réalisations, etc.)
│   ├── db.py                      # Couche d'accès aux données, auth, sessions, analytique & CRUD
│   └── dirnex.db                  # Base de données SQLite (créée/initialisée automatiquement)
└── frontend/
    ├── index.html                 # Page d'accueil publique
    ├── about.html                 # À propos, valeurs & équipe dynamique
    ├── services.html              # Catalogue dynamique des services
    ├── realisations.html          # Projets & réalisations avec filtres par catégorie
    ├── methode.html               # Méthodologie en 4 étapes pilotée par CMS
    ├── actualites.html            # Actualités filtrables & témoignages clients
    ├── contact.html               # Formulaire double mode (Demande de devis / Message simple)
    ├── admin.html                 # Interface Back-office DIRNEX ADMIN
    ├── manifest.webmanifest       # Manifeste PWA
    ├── sw.js                      # Service Worker (cache offline & ressources statiques)
    ├── robots.txt                 # Directives d'indexation
    ├── sitemap.xml                # Plan du site
    ├── css/
    │   ├── index.css              # Styles du site public
    │   └── admin.css              # Styles du Back-office
    ├── js/
    │   ├── api-client.js          # Client HTTP centralisé (`window.DirnexApi`)
    │   ├── index.js               # Hydratation CMS/paramètres, suivi visites & navigation mobile
    │   ├── admin.js               # Contrôleur complet des 14 vues du Back-office
    │   └── pwa.js                 # Enregistrement Service Worker & API notifications
    ├── THEMES/
    │   ├── themes.css             # Tokens CSS consolidés (Light & Dark) + composants sélecteur
    │   ├── theme-manager.js       # Gestionnaire de thème (`light`, `dark`, `auto` OS)
    │   ├── light/                 # Fichiers sources modulaires du thème clair
    │   └── dark/                  # Fichiers sources modulaires du thème sombre
    └── assets/
        ├── icons/                 # Icônes PWA (192x192, 512x512)
        └── images/                # Médias du site + dossier `uploads/` pour les imports Back-office
```

### Flux de communication

```text
[Navigateur Public] ──GET /index.html ...──▶ [DirnexHandler (server.py)] ──▶ [frontend/* (Gzip + Cache)]
        │                                              │
        ├──GET /api/bootstrap──────────────────────────┼──▶ [DirnexDatabase (db.py)] ──▶ [SQLite dirnex.db]
        ├──POST /api/visit─────────────────────────────┤
        └──POST /api/quotes────────────────────────────┼──▶ [db.py] + [DirnexMailer (mailer.py)] ──▶ SMTP
                                                       │
[Back-office Admin] ──Cookie dirnex_session────────────┤
        └──GET/POST/PUT/PATCH/DELETE /api/*────────────┴──▶ Vérification session ─▶ [db.py] / [mailer.py]
```

---

## 2. Base de données (`database/`)

### 2.1 Schéma relationnel (`database/schema.sql`)

La base SQLite repose sur 16 tables et 2 index :

| Table | Rôle principal | Clé primaire / Unicité |
| :--- | :--- | :--- |
| `settings` | Identité visuelle, coordonnées, dimensions/cadrages d'images, SEO, pied de page | `id = 1` (contrainte `CHECK (id = 1)`) |
| `cms_blocks` | Blocs éditables de chaque page (`text`, `textarea`, `image`) + blocs `custom_*` | `(page_id, block_key)` |
| `pages` | Catalogue des 7 pages publiques (`title`, `slug`, `status`, `updated_at`) | `id`, `slug` (`UNIQUE`) |
| `services` | Pôles d'expertise (`title`, `icon`, `category`, `description`, `image`, `active`) | `id` |
| `realisations` | Projets réalisés/en cours (`title`, `category`, `location`, `year`, `image`, `status`, `summary`) | `id` |
| `actualites` | Articles de blog/chantiers (`title`, `category`, `date`, `image`, `published`, `summary`) | `id` |
| `quotes` | Demandes de devis et messages clients (`client`, `contact_ref`, `service`, `budget`, `status`, `message`) | `id` (`DEV-105`, `DEV-106`, …) |
| `quote_replies` | Historique des réponses e-mail envoyées depuis l'admin (`quote_id`, `from_email`, `to_email`, `subject`, `body`, `mail_status`) | `id` (`AUTOINCREMENT`) |
| `team` | Membres de l'équipe (`name`, `role`, `specialty`, `status`) | `id` |
| `testimonials` | Témoignages clients (`author`, `company`, `rating`, `published`, `quote`) | `id` |
| `users` | Comptes d'accès Back-office (`username`, `name`, `password_hash`, `role`, `status`) | `id`, `username` (`UNIQUE`) |
| `sessions` | Jetons de session serveur (`token`, `user_id`, `expires_at`) — TTL 12 h | `token` |
| `notifications` | Alertes générées lors des nouvelles demandes clients (`title`, `detail`, `time`, `read`) | `id` |
| `gallery` | Bibliothèque média (fichiers locaux, uploads et URLs externes) | `file` |
| `site_visits` | Journal des visites (`visitor_id`, `page`, `visited_at`, `visit_date`) + index `idx_site_visits_at`, `idx_site_visits_date` | `id` (`AUTOINCREMENT`) |
| `trash` | Corbeille système stockant l'objet JSON sérialisé avant suppression (`source_table`, `item_id`, `payload_json`) | `id` (`AUTOINCREMENT`) |

### 2.2 Modèles & couche métier (`database/db.py`)

- **`MessageQuote`** (`@dataclass`) : valide et normalise toute soumission issue de `contact.html` (`type = "devis"` ou `"message"`), génère la référence `DEV-xxx` sans collision via `_next_quote_id()` (inspectant `quotes` et `trash`) et crée automatiquement une entrée dans `notifications`.
- **`MediaImage`** (`@dataclass`) : valide les médias locaux (`assets/...`) et URLs distantes (`http://`, `https://`).
- **`DirnexDatabase`** :
  - Utilise un verrou réentrant (`threading.RLock`) pour la sécurité multi-thread lors des écritures.
  - Configure SQLite en mode `WAL` (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout=15000`, `PRAGMA foreign_keys=ON`).
  - L'initialisation `init_db()` est mémoïsée (`_initialized`) afin de ne pas ré-exécuter `schema.sql` à chaque requête HTTP.
  - **Analytique (`_build_analytics`)** : calcule en 4 requêtes SQL agrégées les totaux globaux, journaliers, mensuels, sur 30 jours glissants, annuels et les séries temporelles pour le graphique SVG du tableau de bord.
  - **Corbeille (`delete_row`, `restore_from_trash`, `purge_trash_item`, `empty_trash`)** : toute suppression sur `realisations`, `services`, `actualites`, `quotes`, `team` ou `testimonials` archive l'enregistrement complet en JSON dans `trash` avant suppression, permettant une restauration intégrale. La purge d'un devis supprime aussi ses entrées associées dans `quote_replies`.
  - **Protection de la configuration privée** : `_load_settings(conn, include_private=False)` masque `company_email` sur `/api/bootstrap` (public) et ne l'expose que sur `/api/admin/bootstrap` (authentifié).

### 2.3 Comptes par défaut (initialisation `seed`)

Créés automatiquement par `_seed_default_users()` si la table `users` est vide :

| Identifiant | Nom affiché | Rôle | Mot de passe initial |
| :--- | :--- | :--- | :--- |
| `dirnex_admin` | Administrateur DIRNEX | `Administrateur` | `Dirnex2026!` |
| `josue_dirnex` | Josué Musombo | `Éditeur CMS` | `Dirnex2026!` |
| `support_dirnex` | Support Client | `Gestionnaire Devis` | `Dirnex2026!` |

> **Recommandation déploiement** : modifier immédiatement les mots de passe initiaux depuis l'interface Back-office (*Profil → Changer mon mot de passe* ou *Utilisateurs*) avant mise en production.

### Sécurité appliquée
- Les mots de passe sont **hachés** (PBKDF2-HMAC-SHA256, 600 000 itérations) ; jamais stockés ni chiffrés en clair. Les anciens hash `pbkdf2` à 120 000 itérations restent acceptés puis re-hachés au prochain login.
- Après **5 échecs** de login, le compte est **bloqué 1 heure** (`login_attempts`) ; chaque échec incrémente le compteur et le succès le remet à zéro.
- Les champs sensibles des devis (`client`, `contact_ref`, `budget`, `message`) sont chiffrés en **AES-256-GCM** avec un DEK par devis, lui-même enveloppé (wrapped) par la KEK (`DIRNEX_KEK`/`SECRET_KEY` ou `database/dirnex.kek`). Les anciennes lignes en clair restent lisibles.
- Les routes sensibles (`/api/users`, `/api/settings`, `/api/reset`, purge corbeille) exigent le rôle `Administrateur` ; les autres routes admin exigent une session valide.
- Les endpoints publics `/api/login`, `/api/quotes`, `/api/visit` sont rate-limités par IP ; CORS n'autorise les credentials que pour des origines explicitement listées.

---

## 3. Serveur Backend & API REST (`backend/`)

### 3.1 Serveur HTTP (`backend/server.py`)

- **`FastThreadingHTTPServer(ThreadingHTTPServer)`** : `allow_reuse_address = True`, `daemon_threads = True`.
- **Optimisation réseau & cache** :
  - Compression `gzip` automatique (niveau 6) lorsque `Accept-Encoding: gzip` est supporté et que la charge dépasse 512 octets (`.html`, `.css`, `.js`, `.json`, `.svg`, `.webmanifest`, `.xml`, `.txt` et réponses API JSON).
  - En-têtes `Cache-Control` : `public, max-age=86400` pour les images/icônes, `public, max-age=3600` pour CSS/JS/manifest, `no-cache` pour les pages HTML, `no-store` pour les routes `/api/*`.
  - Listing des répertoires désactivé (`403 Forbidden`) et gestion de `/` vers `/index.html`.
- **Téléversement d'images** (`_save_uploaded_image`) : accepte les Data URLs `jpeg`, `jpg`, `png`, `webp`, `gif` jusqu'à 8 Mo (limite globale du corps JSON à 10 Mo), assainit le nom de fichier, génère un suffixe aléatoire et stocke dans `frontend/assets/images/uploads/`.

### 3.2 Passerelle SMTP (`backend/mailer.py`)

- **`DirnexMailer`** lit sa configuration depuis les variables d'environnement (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_TO`).
- Supporte `SMTP_SSL` sur le port `465` et `STARTTLS` sur les autres ports (défaut `587`), avec timeout de `10 s`.
- Si le serveur SMTP n'est pas configuré, le système bascule proprement en mode persistance base de données (`saved_only`) sans bloquer ni l'envoi client ni l'enregistrement des réponses administrateur.

### 3.3 Référence des endpoints API

#### Endpoints publics
| Méthode | Route | Description | Réponses |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Vérification état serveur + `SELECT 1` SQLite (`db.ping()`) | `200` / `500` |
| `GET` | `/api/bootstrap` | Données publiques (paramètres publics, CMS, blocs `custom_*`, services actifs, réalisations, actualités publiées, équipe active, témoignages publiés, galerie) | `200` |
| `POST` | `/api/visit` | Enregistre une visite (`visitorId`, `page`) et retourne `total` et `today` | `201` |
| `POST` | `/api/review/validate` | Vérifie un code d'avis client (`code`) ; après 3 échecs le code est bloqué 1 h | `200` / `400` / `429` |
| `POST` | `/api/review/submit` | Soumet un avis (`code`, `author`, `company`, `rating`, `quote`) → publié dans `testimonials` | `201` / `400` / `429` |
| `POST` | `/api/quotes` | Crée un devis ou message (`type`, `client`, `email`, `phone`, `service`, `budget`, `message`), génère une notification et déclenche l'e-mail SMTP | `201` / `400` |
| `POST` | `/api/login` | Authentifie (`username`, `password`) et émet le cookie `dirnex_session` (`HttpOnly`, `SameSite=Lax`, `+Secure` si HTTPS) | `200` / `401` |
| `POST` | `/api/logout` | Supprime la session en base et expire le cookie | `200` |
| `GET` | `/api/me` | Retourne l'utilisateur courant si la session est valide | `200` / `401` |

#### Endpoints protégés (session administrateur requise — `401` sinon)
| Méthode | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/admin/bootstrap` | Charge tout l'état Back-office (CMS + schéma, pages, CRUD complet, devis + réponses, notifications, analytique, corbeille) |
| `PUT` | `/api/me/password` | Modifie le mot de passe du compte connecté (`currentPassword`, `newPassword` min. 6 car.) |
| `PUT` | `/api/cms/<page_id>` | Met à jour les champs CMS d'une page et sa date de modification |
| `POST` | `/api/cms/<page_id>` | Ajoute un bloc personnalisé (`custom_*` : `text`, `textarea`, `image`) sur une page |
| `DELETE` | `/api/cms/<page_id>/<block_key>` | Supprime un bloc personnalisé `custom_*` |
| `PUT` | `/api/pages/<page_id>` | Met à jour le titre ou le statut (`Publiée` / `Brouillon`) d'une page |
| `PUT` | `/api/settings` | Met à jour les paramètres globaux (identité, logo, e-mail, dimensions/cadrages images, SEO, footer) |
| `POST` | `/api/services` · `PUT` `/api/services/<id>` | Création / modification d'un service |
| `POST` | `/api/realisations` · `PUT` `/api/realisations/<id>` | Création / modification d'une réalisation |
| `POST` | `/api/actualites` · `PUT` `/api/actualites/<id>` | Création / modification d'une actualité |
| `POST` | `/api/team` · `PUT` `/api/team/<id>` | Création / modification d'un membre d'équipe |
| `POST` | `/api/testimonials` · `PUT` `/api/testimonials/<id>` | Création / modification d'un témoignage |
| `POST` | `/api/users` · `PUT` `/api/users/<id>` | Création / modification (nom, rôle, statut, mot de passe) d'un utilisateur |
| `PATCH` | `/api/<table_toggle>/<id>/toggle` | Inverse le booléen (`services.active`, `actualites.published`, `testimonials.published`, `notifications.read`) |
| `PATCH` | `/api/quotes/<id>` | Met à jour le statut d'un devis (`Nouveau`, `En cours`, `Traité`, `Terminé`) |
| `POST` | `/api/quotes/<id>/reply` | Envoie une réponse par SMTP (`fromEmail`, `toEmail`, `subject`, `body`), l'enregistre dans `quote_replies` et passe le devis à `Traité` |
| `PATCH` | `/api/notifications/read-all` | Marque toutes les notifications comme lues |
| `POST` | `/api/gallery` · `DELETE` `/api/gallery` | Ajoute (upload base64 ou URL) ou retire un média de la galerie |
| `POST` | `/api/review-codes` | Génère un code d'avis client + QR (`clientLabel`, `maxUses`) — session admin |
| `DELETE` | `/api/review-codes/<id>` | Révoque un code d'avis client — session admin |
| `DELETE` | `/api/<resource>/<id>` | Supprime un élément (`services`, `realisations`, `quotes`, `actualites`, `team`, `testimonials`, `users`, `notifications`) avec mise en corbeille pour les tables éligibles |
| `POST` | `/api/trash/<id>/restore` | Restaure un élément depuis la corbeille vers sa table d'origine |
| `DELETE` | `/api/trash/<id>` · `DELETE` `/api/trash` | Purge un élément de la corbeille ou vide toute la corbeille |
| `POST` | `/api/reset` | Réinitialise intégralement la base SQLite avec les données initiales (`seed.sql`) |

---

## 4. Frontend Public & Back-office (`frontend/`)

### 4.1 Pages publiques (7 pages)
- **`index.html`** : bannière héroïque dynamique (`home.heroImage`, `home.heroTitle`, `home.heroSubtitle`, boutons CMS), 4 piliers techniques, section présentation (`home.aboutHeading`, `home.aboutText`), grille des 4 premiers services actifs (`#homeServicesGrid`), grille des 3 dernières réalisations (`#homeRealisationsGrid`), engagements, appel à l'action (`home.ctaHeading`, `home.ctaBtn`).
- **`about.html`** : présentation de l'entreprise, valeurs et section dynamique **Notre équipe** (`#teamGrid`) alimentée depuis la table `team`.
- **`services.html`** : liste dynamique des services actifs avec alternance visuelle gauche/droite.
- **`realisations.html`** : galerie filtrable par catégorie avec statut du chantier (`Livré`, `En cours`, `À venir`).
- **`methode.html`** : processus en 4 étapes pilotées par les blocs CMS `methode.step1*` à `methode.step4*`.
- **`actualites.html`** : articles publiés filtrables par catégorie + grille des témoignages clients publiés.
- **`contact.html`** : formulaire adaptatif **Demande de devis** / **Message simple** (`#devis` / `#message`), liste déroulante des services synchronisée avec la base, validation côté client et retour serveur immédiat.

### 4.2 Back-office `DIRNEX ADMIN` (`admin.html` + `js/admin.js`)
Comprend 14 vues accessibles depuis la barre latérale :
1. **Tableau de bord (`dashboard`)** : KPIs en temps réel (visites, visiteurs uniques, total demandes, nouvelles demandes), graphique SVG multi-périodes (`Ce mois-ci`, `30 derniers jours`, `Cette année`), accès rapides et dernières demandes. Rafraîchissement automatique toutes les 3 secondes sans scintillement (comparaison d'instantané JSON).
2. **Pages (`pages`)** : liste des 7 pages, bascule de statut (`Publiée` / `Brouillon`) et lien direct vers l'éditeur.
3. **Éditeur CMS (`cms`)** : édition de tous les champs textuels/images de chaque page avec aperçu instantané et ajout/suppression de blocs personnalisés (`custom_*`).
4. **Services (`services`)** : CRUD complet, activation/masquage, sélection ou import d'image.
5. **Réalisations (`realisations`)** : CRUD complet, statut et envoi vers la corbeille.
6. **Galerie photos (`gallery`)** : import de fichiers locaux ou ajout par URL.
7. **Demandes de devis (`quotes`)** : filtres par statut, recherche, export CSV, lecture complète, changement de statut, réponse directe via SMTP ou lien `mailto:` et historique des réponses.
8. **Actualités (`actualites`)** : CRUD complet et bascule `Publiée` / `Brouillon`.
9. **Équipe (`team`)** : CRUD complet reflété sur `about.html`.
10. **Témoignages (`testimonials`)** : CRUD complet et bascule `Publié` / `Masqué`.
11. **Utilisateurs (`users`)** : création, modification (nom, rôle, statut, mot de passe) et suppression avec garde-fou sur le dernier compte administrateur.
12. **Notifications (`notifications`)** : suivi des alertes et marquage lu/non lu.
13. **Corbeille (`trash`)** : restauration en un clic ou suppression définitive.
14. **Paramètres (`settings`)** : thème, nom/slogan, logo, ville, téléphones, e-mail société, hauteurs/cadrages d'images, SEO, pied de page et réinitialisation de la base SQLite.

### 4.3 Système de thèmes (`THEMES/`)
- `theme-manager.js` est exécuté dans le `<head>` de chaque page avant le premier rendu afin d'éviter tout flash visuel (*FOUC*).
- Trois modes persistés dans `localStorage` (`dirnex_theme_preference`) : `light`, `dark` et `auto` (synchronisé avec `prefers-color-scheme` et synchronisé entre onglets via l'événement `storage`).
- Tous les tokens CSS sont consolidés dans [themes.css](file:///home/mus/DIRNEX/frontend/THEMES/themes.css) pour supprimer les cascades de requêtes `@import`.

---

## 5. Sécurité & Performance

### Mesures de sécurité en place
- **Mots de passe** : hachage `PBKDF2-HMAC-SHA256` avec sel aléatoire 16 octets et `120 000` itérations, vérifié par `hmac.compare_digest`.
- **Sessions** : jetons cryptographiques générés via `secrets.token_urlsafe(32)`, stockés côté serveur (table `sessions`), transmis par cookie `HttpOnly; Path=/; SameSite=Lax` (et `Secure` automatique sous `X-Forwarded-Proto: https`), expiration 12 h.
- **SQL & XSS** : requêtes SQL paramétrées, listes blanches strictes (`ALLOWED_TOGGLES`, `ALLOWED_DELETES`, `TRASH_TABLES`), échappement systématique côté client (`esc` / `escapeHtml`).
- **Uploads** : validation stricte du préfixe Data URL (`jpeg|jpg|png|webp|gif`), plafonnement à 8 Mo par image et 10 Mo par requête JSON.

### Optimisations de performance
- Consolidation des 16 feuilles de tokens thèmes dans `THEMES/themes.css`.
- Chargement asynchrone non-bloquant de FontAwesome + `preconnect` + préchargement de l'image bannière sur l'accueil + `loading="lazy" decoding="async"` sur les images de contenu.
- Compression Gzip et mise en cache HTTP sur `server.py` + Service Worker (`sw.js`).
- Mémoïsation de `/api/bootstrap` côté client (`api-client.js`) pour éviter les doubles requêtes par page.
- Initialisation SQLite unique au démarrage et requêtes analytiques agrégées.

---

## 6. Installation, configuration & déploiement

### Prérequis
- **Python 3.10+** et la dépendance `cryptography` (`pip install -r requirements.txt`). Le reste utilise les modules standard (`http.server`, `sqlite3`, `smtplib`, `gzip`, `hashlib`, `secrets`).

### Variables d'environnement supportées

| Variable | Défaut | Description |
| :--- | :--- | :--- |
| `PORT` | `8766` | Port d'écoute HTTP |
| `HOST` | `127.0.0.1` (ou `0.0.0.0` si `PORT` est défini) | Interface réseau d'écoute |
| `DIRNEX_DB_PATH` (ou `DB_PATH`) | `database/dirnex.db` | Chemin vers le fichier SQLite (utile pour volume persistant en production) |
| `DIRNEX_KEK` (ou `SECRET_KEY`) | *(vide)* | Clé principale 32 octets (base64 ou hex) pour chiffrer les champs sensibles des devis. Si absente, `database/dirnex.kek` est généré localement (à conserver sur volume persistant, jamais commité). |
| `DIRNEX_UPLOAD_DIR` | `frontend/assets/images/uploads` | Dossier de stockage des images importées depuis l'admin (à pointer vers le disque persistant en production). |
| `CORS_ORIGINS` | `*` | Origines autorisées séparées par des virgules. En production, fixer les domaines exacts (ex. `https://dirnex.co,https://www.dirnex.co`). |
| `SITE_URL` (ou `PUBLIC_SITE_URL`) | `https://dirnex.co` | URL publique du site utilisée pour générer les liens et QR codes des codes d'avis clients. |
| `SMTP_HOST` | *(vide)* | Serveur SMTP (ex. `smtp.gmail.com`) |
| `SMTP_PORT` | `587` | Port SMTP (`465` pour SSL, `587` pour STARTTLS) |
| `SMTP_USER` | *(vide)* | Identifiant / e-mail d'envoi SMTP |
| `SMTP_PASS` | *(vide)* | Mot de passe ou mot de passe d'application SMTP |
| `SMTP_TO` | *(vide)* | Adresse de réception des notifications de devis |

### Lancement local
```bash
python3 backend/server.py
```
- Site public : `http://127.0.0.1:8766/index.html`
- Back-office : `http://127.0.0.1:8766/admin.html`
- Réinitialisation manuelle de la base : `python3 database/db.py`

### Déploiement en production (VPS, Docker, Render, Railway, Fly.io)
1. Définir la commande de démarrage : `python3 backend/server.py`.
2. Monter un volume/disque persistant et pointer `DIRNEX_DB_PATH` (ex. `/var/data/dirnex.db`) et `DIRNEX_UPLOAD_DIR` (ex. `/var/data/uploads`) vers ce disque, afin de conserver la base SQLite, les images importées et les DEK wrappés. Sur Render, les disques exigent un plan payant : voir le bloc commenté dans `render.yaml`.
3. Définir `DIRNEX_KEK` en secret (32 octets base64/hex) pour ne pas dépendre du fichier `database/dirnex.kek` éphémère.
4. Configurer le healthcheck sur `GET /api/health` (attend `200 OK` avec `{"status": "ok", "database": "sqlite", "engine": "python"}`).
5. Configurer les variables `SMTP_*` pour activer l'envoi réel des e-mails ; sans elles le système reste en mode `saved_only`.

---

## 7. Protocole d'évaluation du système

Pour mener une évaluation complète du système en environnement de test ou de pré-production, vérifier les points suivants :

1. **Santé & Performance HTTP** :
   - Vérifier `GET /api/health` → statut `200`, `database: "sqlite"`.
   - Vérifier les en-têtes `Content-Encoding: gzip` et `Cache-Control` sur les pages, CSS, JS et images.
2. **Parcours visiteur public** :
   - Parcourir les 7 pages (`index.html`, `about.html`, `services.html`, `realisations.html`, `methode.html`, `actualites.html`, `contact.html`) en mode **Clair** et **Sombre** (desktop + mobile).
   - Tester les filtres de catégories sur `realisations.html` et `actualites.html`.
   - Soumettre une **Demande de devis** puis un **Message simple** sur `contact.html`.
3. **Parcours administrateur (`admin.html`)** :
   - Vérifier le refus d'accès (`401`) sans session, puis se connecter avec `dirnex_admin`.
   - Contrôler sur le **Tableau de bord** l'incrémentation des visites et l'apparition des nouvelles demandes soumises.
   - Ouvrir un devis, changer son statut, envoyer une réponse et exporter le CSV.
   - Modifier un texte dans l'**Éditeur CMS**, ajouter un bloc personnalisé et vérifier la répercussion immédiate sur la page publique correspondante.
   - Tester l'ajout, la modification, la mise en corbeille et la restauration d'une réalisation ou d'un service.
   - Tester l'ajout d'une image dans la **Galerie photos** et la mise à jour d'un paramètre global dans **Paramètres**.
4. **Validation technique automatisée** :
   - Compilation Python : `python3 -m py_compile backend/server.py backend/mailer.py database/db.py`
   - Tests sécurité (stdlib) : `python3 tests/test_dirnex_security.py`
   - Validation syntaxe JS (si Node.js est présent) : `node --check frontend/js/*.js frontend/THEMES/theme-manager.js frontend/sw.js`
