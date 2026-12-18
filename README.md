# Retro Hamsters · Serveur V1

*Different hardware. Same chaos.*

Serveur local de stratégie au tour par tour. Une manche réunit deux à quatre équipes et jusqu’à seize hamsters. La même API peut héberger plusieurs manches indépendantes. Le serveur fixe les tours, les collisions, le temps et le résultat.

## Déploiement sur une DEV1-S à Paris

Pour une VM neuve, suivre l’[installation rapide en SSH](deploy/INSTALLATION.md). Le [guide Scaleway](deploy/README.md) explique comment déployer le serveur et le client web avec Caddy, HTTPS et une liste d’IP autorisées. La surcharge de déploiement garde PostgreSQL, Redis, l’API et la passerelle sur des réseaux Docker privés. Utiliser le lanceur `./deploy/scaleway` pour cette pile. Les commandes ci-dessous restent celles du mode local autonome.

## Démarrer depuis un clone propre

Prérequis pour jouer sur l’hôte, Docker avec Compose v2 et BuildKit. Le premier lancement télécharge les images et les paquets npm. Aucun service local préinstallé, fichier de secrets ou dépôt voisin n’est requis.

```sh
docker compose up --build
```

Dans un autre terminal du même dossier, vérifier la disponibilité.

```sh
docker compose ps
curl -fsS http://127.0.0.1:3100/health/live
curl -fsS http://127.0.0.1:3100/health/ready
```

Attendre `{"ok":true}` sur `ready`. Le service `initialize` crée une fois deux secrets aléatoires indépendants dans des volumes dédiés. Sa sortie avec le code 0 est normale. PostgreSQL 17 et Redis 8 démarrent ensuite. L’API Node.js 24 exécute la migration du catalogue dans une transaction protégée par un verrou avant de prendre des commandes. `live` confirme le fonctionnement du processus. `ready` demande aussi la disponibilité du catalogue et de la publication.

Pour un lancement en arrière-plan avec attente de disponibilité, utiliser `docker compose up --build -d --wait`. Après le premier téléchargement et la construction, `docker compose up -d --wait` utilise les images locales. `docker compose down` arrête la pile et conserve les volumes. Un redémarrage de l’API efface les parties et sessions. Les volumes PostgreSQL et les secrets restent associés.

## Jouer à deux sur le LAN

1. Sur l’hôte, laisser cette pile en fonctionnement. Depuis le [dépôt web](https://github.com/MatthieuWevox/retro-hamsters-web) de la même version, lancer `npm ci` puis `npm start` avec Node.js 24. Ces deux commandes construisent le client et lancent sa passerelle.
2. Sur l’hôte, ouvrir [http://127.0.0.1:5173](http://127.0.0.1:5173). Sur un autre poste de la salle, utiliser l’IPv4 de l’hôte, par exemple `http://192.168.1.20:5173`. Autoriser TCP 5173 depuis le réseau local de confiance. Les navigateurs n’ont besoin que de ce port. L’API sur 3100 renvoie du JSON.
3. Créer une partie, relever l’ID et révéler brièvement le code au second joueur. Le second choisit **Rejoindre** et saisit son pseudo, l’ID et le code. Pour un duel court, choisir **Petite** et **1** hamster. Les deux joueurs choisissent **Je suis prêt**, puis le créateur **Lancer la partie**.
4. Avancer d’un pas vers le centre avec chaque hamster, viser l’adversaire et alterner les tirs. Si un hamster est enfermé sous terre, ouvrir le plafond au lance-roquettes, puis sauter vers un bord quand ce hamster rejoue. Vérifier le même résultat et le retour à l’accueil sur les deux postes.

Les noms Docker `postgres` et `redis` ne se résolvent qu’à l’intérieur de la pile. Sur une machine distante, `127.0.0.1` désigne cette machine elle-même.

## Intégrer un adaptateur étudiant

**La V1 du jeu utilise désormais le protocole 2.2.** Mettre à jour la passerelle, les clients et les adaptateurs ensemble. Les anciennes commandes HTTP et les enveloppes Redis de version 1 sont incompatibles avec le nouvel inventaire. Les migrations de l’[arsenal](db/002_arsenal.sql) et de la [physique](db/003_physics.sql) s’appliquent automatiquement sur une installation existante et conservent les volumes. Prévoir le redémarrage entre deux manches.

Le [protocole public](https://github.com/MatthieuWevox/retro-hamsters-protocol) fournit OpenAPI, JSON Schema, types, exemples et validateur autonome. Le serveur embarque une copie des modèles compatibles dans [src/protocol.v2.json](src/protocol.v2.json) et [src/contract.ts](src/contract.ts). Aucune génération ni lecture d’un autre répertoire n’a lieu au lancement.

Par défaut, HTTP et Redis écoutent uniquement sur l’adresse locale de l’hôte. Pour des adaptateurs sur d’autres postes, fixer `RH_BIND` à l’adresse de l’interface de la salle avant de démarrer la pile, par exemple `RH_BIND=192.168.1.20 docker compose up --build`. Configurer les adaptateurs, y compris la passerelle située sur le même hôte, avec `API_URL=http://192.168.1.20:3100`, `REDIS_HOST=192.168.1.20` et `REDIS_PORT=6379`. Si le pare-feu le permet, restreindre TCP 3100 et 6379 aux adresses de ces adaptateurs.

Chaque adaptateur s’inscrit par `POST /api/v2/adapters` avec `{}`. Il reçoit des identifiants distincts et des droits de lecture limités aux canaux de ses propres parties. Les lecteurs spectateurs ne sont pas autorisés sur les conversations. Un même adaptateur peut desservir plusieurs personnes et plusieurs parties. Il doit filtrer les sorties individuelles, même quand il mutualise une souscription. Les secrets ne figurent ni dans les événements ni dans les journaux. Ne jamais transmettre de secret Redis à un navigateur.

Le réseau de salle est supposé contrôlé. HTTP, WebSocket et Redis utilisent ici des transports locaux en clair. Limiter l’exposition au LAN, filtrer les ports et utiliser un tunnel chiffré si le contexte l’impose.

### Configuration facultative de Compose

| Variable | Valeur initiale | Rôle |
|---|---|---|
| `RH_BIND` | `127.0.0.1` | Adresse de publication de l’API et de Redis |
| `RH_API_PORT` | `3100` | Port HTTP côté hôte |
| `RH_REDIS_PORT` | `6379` | Port de lecture côté hôte |
| `GAME_SEED` | Aléatoire | Graine entière reproductible du terrain et du vent. Les accès restent aléatoires. |
| `BURROW_CHANCE` | `30` | Pourcentage entier de cartes contenant un hamster sous terre, de 0 à 100. La surcharge ne modifie pas PostgreSQL. |
| `RH_NPM_CA` | Aucune autorité supplémentaire | Chemin d’un certificat public PEM pour un proxy TLS local pendant la construction. Le secret de construction BuildKit n’entre pas dans l’image. |

En environnement Cloud équipé, Compose prend `CODEX_PROXY_CERT` comme valeur de repli, puis un fichier vide du dépôt. La vérification TLS npm reste activée. En cas de port occupé, choisir d’autres ports avec les variables ci-dessus et les répercuter dans la passerelle.

## Régler la physique

`GET /api/v2/physics` expose le catalogue chargé au démarrage sans jeton. Il complète `State.rules` sans modifier les messages V2. Dans PostgreSQL, `game_rules.physics` porte les réglages de la [migration 003](db/003_physics.sql). La poussée et la hauteur sont maximales au centre de l’impact. L’effet décroît jusqu’au bord du souffle. Un mur ou un hamster peut bloquer le recul.

| Paramètre | Valeurs admises |
|---|---|
| `rocket.waveRadius`, `grenade.waveRadius` | 0 à 32 cellules. Zéro désactive le souffle. Maximum de 19 pour la roquette si les terriers sont activés. |
| `rocket.push`, `grenade.push` | 0 à 24 cellules de déplacement horizontal maximal |
| `rocket.lift`, `grenade.lift` | 0 à 12 cellules d’élévation maximale |
| `pistol.recoil` | 0 à 8 cellules de recul |
| `fuseMs`, `waveMs` | Mèche de 500 à 6 000 ms et propagation visuelle de 1 à 200 ms |
| `fallHeights` | Seuil fixé à 4 par le protocole. Les PV par palier dépendent de `rules.fallDamage`. |

La [migration 004](db/004_rocket_wave.sql) ramène le rayon du souffle de 14 à 9 cellules au prochain démarrage. Toute autre valeur existante reste inchangée.

Pour limiter uniquement le souffle de la roquette à 7 cellules en local, exécuter ces commandes **entre deux parties**. Redémarrer l’API ferme les sessions en mémoire. La valeur initiale se rétablit avec 9.

```sh
docker compose exec -T postgres psql -U hamsters -d hamsters -v ON_ERROR_STOP=1 <<'SQL'
UPDATE game_rules
SET physics = jsonb_set(physics, '{rocket,waveRadius}', '7')
WHERE version = 1;
SQL
docker compose restart api
docker compose up -d --wait
curl -fsS http://127.0.0.1:3100/api/v2/physics
```

## Compiler et tester

Pour intervenir sur le code côté hôte, utiliser Node.js 24 et npm. Lancer les commandes depuis la racine du dépôt.

```sh
npm ci
npm run typecheck
npm run build
npm test
docker compose up --build -d --wait
npm run test:integration
```

`npm test` utilise une horloge contrôlée, des graines reproductibles et Fastify en mémoire. `npm run test:integration` utilise l’API et Redis réellement publiés ainsi que `docker compose exec` pour contrôler PostgreSQL. Il crée des parties de test sur la pile du dossier courant. Avec une adresse personnalisée, préciser `API_URL` et `REDIS_HOST`, et conserver les variables `RH_API_PORT` et `RH_REDIS_PORT` de Compose. La [recette](docs/RECETTE.md) distingue les contrôles du moteur, du réseau et des navigateurs.

Le développement direct avec `npm run dev` ou `npm run build` puis `npm start` suppose une base accessible par `DATABASE_URL` ou les variables `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD_FILE`, et une instance Redis dédiée indiquée par `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD_FILE`. Seul le service de jeu doit pouvoir gérer les ACL et publier. Les variables de connexion `HOST` et `PORT` valent par défaut `127.0.0.1` et `3100`. Le chemin Compose est autonome et ne demande aucune de ces valeurs internes.

## Organisation et choix V1

- [Moteur](src/engine) · une seule boucle Node.js. Chaque mutation et l’avancement des échéances s’exécutent dans une section synchrone par partie. Aucune attente réseau pendant l’attribution d’une place. La graine et l’horloge sont injectées. La rotation suit l’ordre d’arrivée et les numéros vivants.
- [API](src/api/app.ts) · Fastify vérifie les schémas sans coercition. Les corps sont limités à 2 048 octets. Les actions authentifiées sont mémorisées par session et identifiant de commande, refus métier compris. Une reprise conserve ce registre. Une preuve facultative `resumeId` permet de retrouver une réponse perdue jusqu’au premier battement de la nouvelle session ou à son absence.
- [Publication](src/infra/redis.ts) · un seul flux de commandes Redis ordonne les modifications de droits et les publications. `events` transporte un instantané par révision. `fx` et `social` sont facultatifs. Après une panne, les droits sont reconstruits et les lecteurs relisent `state`. Les signaux de présence HTTP restent indépendants.
- [Catalogue](db/001_catalog.sql) · réglages, objets et profils de cartes dans PostgreSQL, validés au démarrage. Aucun joueur, historique, terrain courant ou jeton persistant. Une seule instance de moteur doit utiliser la pile dédiée.

Les réglages du [cahier des charges](docs/Retro-Hamsters-V1.md) sont conservés. Une partie démarre avec trois hamsters par équipe par défaut, 100 PV chacun, sur la carte moyenne. Les tailles vont de 160 × 90 à 480 × 270. L’ambiance « Le bureau » est indépendante des cellules solides.

La silhouette de collision occupe 7 × 8 cellules. Une demande de mouvement couvre au plus 8 pas, avec une montée de 3 cellules au maximum. Le vent est un indice de −8 à +8. La marche et le saut conservent le tour. Un saut sur terrain plat couvre 16 cellules et culmine à 16 cellules de hauteur. Une descente de quatre hauteurs de hamster (32 cellules) coûte 5 PV, puis 5 PV par tranche complète de 4 cellules supplémentaires. Seul le dénivelé des pieds compte. Saut, recul, disparition d’un appui et cratère suivent cette même règle. La sortie par le bas élimine le personnage. La commande `pass` rend la main. Le passage au mode spectateur privé ou un nouveau code privé révoque les anciens observateurs.

| Objet | Réserve d’équipe | Dégâts directs | Effets |
|---|---|---|---|
| Lance-roquettes, sélection initiale | ∞ | 65 PV | Vent et explosion à l’impact. Dégâts sur 18 cellules, souffle sur 9, cratère de rayon 11. |
| Grenade | ∞ | 55 PV | Mèche de 3 s, jusqu’à deux rebonds puis roulage et arrêt. Rayon de dégâts de 15 cellules, souffle sur 11, cratère de rayon 9. |
| Pistolet | 10 | 40 PV | Recul de la cible jusqu’à 3 cellules. Une balle par tir accepté, même en cas de raté. |

Une grenade restée sur le plateau publie deux rapports `actionResolved` pendant le même tour. Le premier lance la trajectoire sans modifier le sol. À la fin de la mèche, le serveur retire les cellules solides à 9 cellules ou moins du centre de la grenade. Il résout le souffle et les chutes sur ce nouveau terrain. Le deuxième rapport liste les lignes modifiées dans `changedRows`. Le cratère reste indépendant du souffle et des dégâts. Un contact avec une cible pendant le vol ne déclenche pas l’explosion. Hors plateau, le projectile disparaît. Pour une roquette ou une balle, le premier rapport contient déjà les conséquences du tir. Un adaptateur peut appliquer tous les instantanés par révision sans simuler les trajectoires.

La puissance des deux premiers objets varie de 10 à 100. Un terrier fermé réserve 23 cellules libres en hauteur sous le plafond. Depuis la position de départ, une roquette à 90° et à puissance 100 ouvre le toit à 19 cellules du centre du hamster, au-delà du rayon de dégâts de 18 cellules. Les dégâts de proximité s’appliquent à tous, tireur compris, si une paroi trop proche est touchée. Les rebords sont 14 cellules au-dessus des pieds. Au prochain tour du hamster, un saut directionnel lui permet de sortir et il peut encore tirer. Les animations des sauts et des tirs sont facultatives. Les changements de terrain et les positions définitives sont toujours dans l’instantané.

Pour que cette issue reste possible, le profil de terrier fourni exige une silhouette de 7 × 8, un saut de 16 × 16, un cratère de roquette de rayon 11 et des rayons de dégâts et de souffle au plus égaux à la distance entre le centre du hamster et le plafond. Le serveur vérifie aussi que le tir vertical à puissance maximale atteint le centre du plafond même par vent maximal. Si le catalogue personnalisé est incompatible, le contrôle au démarrage échoue. Pour utiliser un autre profil, désactiver les terriers avec `BURROW_CHANCE=0`.

Pour reproduire ce cas en local, exécuter `GAME_SEED=5 docker compose up --build` puis choisir une petite carte et un seul hamster par équipe à deux joueurs. Avec la probabilité par défaut, le premier joueur commence sous terre. La graine `2` place le second dans le terrier et `42` donne un duel en surface.

Le tour dure 60 secondes. Les signaux de présence arrivent toutes les 5 secondes, l’absence est constatée à 15 secondes. Si une échéance de tour coïncide exactement avec une absence, le tour déjà écoulé passe au suivant. Une pause fige les deux chronos. Après 30 minutes actives, les survivants perdent simultanément 5 PV par nouveau tour d’équipe. Une manche sans joueurs est conservée 10 minutes. Un lobby vide est supprimé immédiatement.
