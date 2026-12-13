# Régulation intelligente du trafic — Casablanca

Plateforme pédagogique de simulation et d’analyse du trafic à Casablanca. Elle exécute des scénarios SUMO avec deux stratégies de feux — **Feu fixe** et **Max-Pressure** — puis permet de suivre et comparer leurs résultats. Le trafic est simulé ; il ne s’agit pas de circulation réelle en direct.

## Sommaire

- [Objectif et fonctionnalités](#objectif-et-fonctionnalités)
- [Architecture](#architecture)
- [Parcours d’une simulation](#parcours-dune-simulation)
- [Comptes et activité](#comptes-et-activité)
- [Technologies](#technologies)
- [Installation avec Docker](#installation-avec-docker)
- [Développement local](#développement-local)
- [API et événements Kafka](#api-et-événements-kafka)
- [Organisation du code](#organisation-du-code)
- [Vérifications](#vérifications)
- [Limites connues](#limites-connues)
- [Attribution](#attribution)

## Objectif et fonctionnalités

L’objectif est d’étudier comment différentes commandes de feux influencent la circulation simulée d’un réseau de Casablanca. Chaque expérience utilise un scénario, un mode, une graine aléatoire et une durée simulée. La graine sert à rejouer des conditions comparables. Pour une comparaison contrôlée, conserver le même scénario, la même graine et la même durée, puis ne changer que le mode.

L’application propose :

- **Lancement et direct** : choix du scénario, du mode et de la graine ; démarrage/arrêt ; carte, phases, files, vitesse, attente et débit.
- **Analyse véhicule** : observations et indicateurs de trajectoire, vitesse et attente.
- **Historique** : liste paginée des simulations du compte, filtres et réouverture des analyses.
- **Comparaison** : analyse des écarts entre simulations admissibles.
- **Campagne** : exécutions multiples et statistiques agrégées disponibles.
- **Activité** : journal de création du compte, connexion réussie, déconnexion explicite et lancement/arrêt de simulation.
- **Administration** : consultation des comptes Analyste et du journal global, uniquement pour le compte administrateur configuré.

Les unités sont indiquées dans l’interface : vitesse en m/s, distance en m, attente et durée en s, débit en véhicules/min. **Temps simulé (s)** désigne l’horloge de SUMO, pas le temps réel écoulé devant l’écran. Une seule simulation peut être active à la fois.

## Architecture

```mermaid
flowchart LR
  UI[React dashboard\nMUI · Plotly · Leaflet] -->|HTTP| GW[Spring Cloud Gateway\nport 8080]
  UI <-->|STOMP WebSocket| GW
  GW --> BE[Spring Boot manager]
  BE --> DB[(PostgreSQL)]
  BE -->|contrôle start/stop/status| API[FastAPI]
  API --> SIM[SUMO + TraCI]
  SIM --> CTRL[Feu fixe ou Max-Pressure]
  CTRL --> PUB[Publication d’événements]
  PUB --> K[(Apache Kafka)]
  K --> BE
  K --> TRACK[Service de suivi]
  TRACK -->|vehicle.indicators| K
  K --> SUP[Service de supervision]
  SUP -->|supervision.alerts| K
```

| Service Compose | Rôle |
| --- | --- |
| `frontend` | Interface React, visualisations et connexion STOMP. |
| `gateway` | Point d’entrée du navigateur, routage et CORS. |
| `backend` | API, authentification, contrôle d’accès, Kafka, STOMP et persistance. |
| `simulation` | API FastAPI qui lance et contrôle SUMO/TraCI. |
| `kafka` | Transport des événements entre les services. |
| `tracker` | Calcul d’indicateurs par véhicule depuis les observations. |
| `supervision` | Détection de seuils et publication d’alertes. |
| `postgres` | Stockage durable des comptes, simulations et résultats. |

Dans Compose, l’interface est sur `http://localhost:3000`, la passerelle sur `http://localhost:8080` et l’API simulation est accessible aux services à `http://simulation:8000`.

## Parcours d’une simulation

```mermaid
sequenceDiagram
  actor Analyste
  participant UI as React
  participant GW as Gateway
  participant BE as Manager Spring
  participant SUMO as FastAPI / SUMO
  participant K as Kafka
  participant DB as PostgreSQL
  Analyste->>UI: choisit scénario, mode, graine
  UI->>GW: POST /api/simulations avec jeton
  GW->>BE: transmet la requête
  BE->>DB: crée l’exécution et son propriétaire
  BE->>SUMO: démarre le scénario
  SUMO->>K: publie observations, états et fin
  K->>BE: transmet les événements
  BE->>DB: persiste les résultats
  BE-->>UI: diffuse les canaux STOMP
  UI-->>Analyste: met à jour carte, courbes et tableaux
```

## Comptes et activité

Les utilisateurs créent un compte ou se connectent. Les mots de passe sont hachés côté serveur. Après connexion, le backend remet un jeton signé à durée limitée ; l’interface le conserve dans `sessionStorage`. Le rôle **Administrateur** est accordé à l’adresse définie par `ADMIN_EMAIL` ; tous les autres comptes ont le rôle **Analyste**. Ce rôle est calculé par le backend à partir de la configuration, et n’est pas modifiable depuis l’interface.

Pour créer l’administrateur, définissez `ADMIN_EMAIL` dans le fichier `.env` à la racine, puis créez un compte dans l’application avec cette même adresse e-mail. Si l’application tourne déjà, recréez le backend pour appliquer la configuration : `docker compose up -d --build backend`. Connectez-vous avec ce compte : l’onglet **Administration** apparaît alors. Gardez l’accès à cette adresse e-mail et à son mot de passe ; la configuration seule ne crée pas de compte.

Chaque simulation et campagne a un propriétaire. Les endpoints d’historique, d’analyse et les abonnements WebSocket vérifient la propriété. Le premier compte créé récupère les anciennes exécutions et campagnes sans propriétaire ; les comptes ultérieurs voient leurs propres données.

La page **Activité** consulte `GET /api/activity` et affiche les entrées personnelles de la table PostgreSQL `analyst_activity`. La page **Administration** (routes `GET /api/admin/users` et `GET /api/admin/activity`) expose la liste des comptes et le journal paginé de tous les comptes à l’administrateur uniquement. Le backend vérifie le rôle sur chaque requête ; masquer l’onglet côté interface n’est pas la protection d’accès.

| Événement | Signification |
| --- | --- |
| `ACCOUNT_CREATED` | Compte créé avec succès. |
| `LOGIN` | Connexion réussie. |
| `LOGOUT` | Déconnexion explicite depuis l’application. |
| `SIMULATION_STARTED` | Simulation lancée, avec son identifiant, scénario, mode, graine et durée demandée. |
| `SIMULATION_STOPPED` | Arrêt demandé pour une simulation. |

Les événements anciens ne sont pas reconstruits. Les tentatives de connexion échouées, la fin naturelle d’une simulation et les expirations de session ne sont pas consignées ; il s’agit d’un journal d’activité applicatif limité, pas d’un audit de sécurité exhaustif.

## Technologies

- SUMO et TraCI ; Python et FastAPI.
- Apache Kafka.
- Java, Spring Boot, Spring Cloud Gateway, Spring Data JPA et WebSocket/STOMP.
- PostgreSQL.
- React 19, TypeScript, Vite, Material UI, Plotly.js et Leaflet.
- Docker Compose.

Les dépendances sont listées dans `requirements.txt`, les fichiers Maven `pom.xml`, et `frontend/package.json`/`package-lock.json`.

## Installation avec Docker

Prérequis : Docker Desktop et Docker Compose. À la racine du dépôt, dans PowerShell :

```powershell
Copy-Item .env.example .env
```

Modifiez `.env` pour définir un vrai mot de passe PostgreSQL et un secret JWT aléatoire d’au moins 32 caractères. Ne partagez pas et ne commitez jamais `.env`.

```env
POSTGRES_USER=pfa
POSTGRES_PASSWORD=un-mot-de-passe-local-solide
POSTGRES_DB=traffic
JWT_SECRET=remplacer-par-au-moins-32-caracteres-aleatoires
CORS_ALLOWED_ORIGINS=http://localhost:3000
```

Construisez et démarrez les services :

```powershell
docker compose up -d --build
docker compose ps
```

Ouvrez [http://localhost:3000](http://localhost:3000), créez votre compte, puis lancez une simulation. Le premier démarrage construit les images ; attendez que les services soient prêts.

Logs et arrêt :

```powershell
docker compose logs --tail 200 backend
docker compose logs --tail 200 simulation
docker compose logs --tail 200 gateway
docker compose down
```

`docker compose down` conserve le volume PostgreSQL. `docker compose down -v` supprime également les données persistantes locales.

## Développement local

### Interface

```powershell
Copy-Item frontend/.env.example frontend/.env.local
cd frontend
npm ci
npm run dev
```

Vite sert l’interface en développement et relaie les requêtes API/WebSocket selon `frontend/vite.config.ts`. L’URL du service peut être définie dans `frontend/.env.local`. Pour construire : `npm run build`.

### Python et SUMO

Prérequis : Python 3.10+, SUMO avec `sumo` et `SUMO_HOME` configuré. À la racine :

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:SUMO_HOME = "C:\Program Files (x86)\Eclipse\Sumo"
$env:Path = "$env:SUMO_HOME\bin;$env:Path"
```

Adaptez le chemin à votre installation. Les scénarios et leurs flux sont dans `simulation/scenarios/`. L’API de contrôle peut être démarrée depuis `simulation/` :

```powershell
python -m uvicorn api:app --host 0.0.0.0 --port 8000
```

Sa documentation interactive est sur `http://localhost:8000/docs`. Elle expose `POST /start`, `POST /stop` et `GET /status`.

Un parcours Kafka indépendant de l’application web peut être exploité avec `simulation/sim_publisher.py`, `simulation/kafka_to_jsonl.py` et `simulation/tracker.py`. Les scripts acceptent `--help` pour les options.

## API et événements Kafka

Les principales routes applicatives sont exposées sous `/api` par la passerelle :

| Méthode et route | Utilité |
| --- | --- |
| `POST /api/auth/register` | Créer un compte. |
| `POST /api/auth/login` | Se connecter et recevoir un jeton. |
| `GET /api/auth/me` | Lire le compte courant. |
| `GET /api/activity?page=0&size=20` | Lire le journal personnel. |
| `POST /api/activity/logout` | Enregistrer une déconnexion explicite. |
| `GET /api/admin/users` | Administrateur : lister les comptes et leurs rôles calculés. |
| `GET /api/admin/activity?page=0&size=50` | Administrateur : lire le journal global paginé. |
| `GET /api/scenarios` | Lister les scénarios. |
| `POST /api/simulations` | Démarrer une simulation. |
| `GET /api/simulations?page=0&size=20` | Lire l’historique paginé du compte. |
| `POST /api/simulations/{id}/stop` | Arrêter une simulation autorisée. |
| `GET /api/comparisons?firstId=…&secondId=…` | Comparer deux exécutions. |
| `GET` / `POST /api/campaigns` | Consulter ou créer des campagnes. |

Les endpoints protégés attendent `Authorization: Bearer <jeton>`. Les principaux sujets Kafka :

| Sujet | Données |
| --- | --- |
| `simulation.events` | Événements de début, fin et état du run. |
| `vehicle.observations` | Positions, vitesses, attentes et sorties. |
| `intersection.state` | Phases des feux, files et mesures d’intersection. |
| `signal.decisions` | Décisions et changements de phase. |
| `vehicle.indicators` | Résultats calculés par le tracker. |
| `supervision.alerts` | Alertes émises par la supervision. |

Le tableau de bord utilise STOMP sur `/ws` pour recevoir l’activité d’une simulation. Le service de supervision produit notamment une alerte si la vitesse moyenne du boulevard passe sous 5 m/s, ou lorsque l’activité Max-Pressure dépasse quatre changements/décisions sur une fenêtre de 60 secondes simulées. Le débit repose sur les sorties de véhicules par fenêtre de 60 secondes ; toute extrapolation horaire est une estimation.

## Organisation du code

```text
.
├── backend/                  # API Spring, auth, STOMP, Kafka, base de données
├── frontend/                 # Application React et visualisations
├── gateway/                  # Passerelle Spring Cloud Gateway
├── simulation/
│   ├── api.py                # Contrôle FastAPI
│   ├── sim_publisher.py      # SUMO et publication des événements
│   ├── signal_control.py     # Stratégies de contrôle des feux
│   ├── tracking_service.py   # Indicateurs des véhicules
│   ├── supervision_service.py# Alertes sur la circulation simulée
│   └── scenarios/            # Scénarios Casablanca et fichiers de flux
├── docker-compose.yml        # Infrastructure de développement
├── requirements.txt          # Dépendances Python
└── .env.example              # Modèle de configuration local
```

## Vérifications

```powershell
mvn -f gateway/pom.xml test
mvn -f backend/pom.xml test
python -m unittest discover -s simulation -p "test_*.py"
cd frontend
npm ci
npm run build
```

Contrôles manuels : créer un compte, se déconnecter/reconnecter et vérifier **Activité** ; lancer chaque mode sur le même scénario/graine ; contrôler carte, files et unités ; rouvrir les analyses et essayer une comparaison de runs terminés et complets ; créer une campagne et consulter ses statistiques.

## Limites connues

- Cette plateforme est une simulation, elle n’est pas connectée à des feux ni capteurs réels.
- Le journal d’activité ne contient actuellement que création de compte, connexions réussies et déconnexions explicites.
- Une durée affichée comme atteinte ne garantit pas à elle seule que l’exécution est marquée complète : cette décision dépend aussi des événements/compteurs attendus reçus.
- Aucune licence n’a encore été choisie pour le code du projet.

## Attribution

Le réseau utilise des données OpenStreetMap, soumises à l’Open Database License (ODbL). © OpenStreetMap contributors — [copyright et attribution](https://www.openstreetmap.org/copyright).
