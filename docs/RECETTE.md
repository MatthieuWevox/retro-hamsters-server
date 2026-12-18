# Recette du serveur · Physique, arsenal et terriers

## Cratères de grenade · Protocole 2.2

- Les 47 tests du serveur passent avec le typage et la compilation. Sur un sol plat, le test vérifie chaque cellule du cratère autour de la position finale après rebonds et roulage. Une explosion en altitude hors de portée du sol et une sortie de carte laissent le terrain intact.
- Le terrain reste identique jusqu’à 2 999 ms. À 3 000 ms, une seule détonation le modifie, même après une reprise et une répétition de la commande. Dans le test du plancher percé, souffle désactivé, le tireur perd 41 PV à l’explosion et 10 PV en tombant de 37 cellules.
- Les six tests d’intégration passent sur PostgreSQL, Redis et l’API lancés avec Docker Compose. Les lignes modifiées du rapport Redis correspondent à la différence entre les états HTTP. Le test du protocole couvre 16 routes et 22 messages sur trois canaux.
- Deux navigateurs ont joué une manche avec des grenades lancées aux pieds du tireur sur la petite carte, graine 5. Les deux premiers tirs le font descendre de 8 puis 9 cellules. Les deux écrans confirment la victoire de l’adversaire à la troisième explosion.

## Physique du protocole 2.1

- Les 44 tests du serveur passent avec le typage et la compilation. Les cas déterministes couvrent les projections simultanées, le souffle désactivé, le recul arrêté par un mur ou un hamster et la chute dans un puits après destruction de son plafond. À 31, 32, 35 et 36 cellules, les pertes sont respectivement de 0, 5, 5 et 10 PV.
- L’horloge contrôlée vérifie les PV à 2 999 ms et à 3 000 ms, une détonation unique après reprise, et une victoire après le départ du lanceur. La simulation aléatoire déterministe vérifie les collisions et la terminaison sur 64 manches.
- Les cinq tests d’intégration sur Docker Compose et les deux tests de configuration du déploiement passent. Une base de test préparée avec les migrations 001 et 002 et une valeur personnalisée de dégâts a été migrée sans perdre ce réglage. Deux relectures du catalogue ont confirmé la persistance du rayon et de la mèche personnalisés.
- Un clone propre de la branche serveur a démarré avec `docker compose up --build -d --wait`, sur les ports locaux 3112 et 6392. Avec la graine 42, les échanges ont été validés en surface puis avec un rayon de roquette de 12 cellules et une mèche de 1 350 ms après redémarrage de l’API.
- Le contrôle du protocole couvre 16 routes, 22 messages et les trois canaux Redis. Le tir latéral dans le terrier coûte 47 PV, décale le tireur d’une cellule puis le laisse tomber de deux cellules. Un tir vertical à pleine puissance reste sans danger.
- Deux processus Chromium ont joué le duel de la petite carte avec `GAME_SEED=5`. Les deux ont affiché la victoire de Léa, à 20 PV contre 0. Le premier tir au pistolet a fait reculer Hugo de trois cellules avant sa marche.

## Historique des contrôles du protocole 2.0

- `npm run typecheck`, `npm run build` et les 37 tests de `npm test` réussissent. Les tests couvrent notamment les 10 balles communes, les deux stocks illimités, le refus après épuisement, les rebonds et les collisions des sauts.
- Le test de sortie couvre les quatre tailles, deux à quatre équipes et un à quatre hamsters par équipe. Sur 18 graines pour chacune de ces 48 configurations, les 864 terriers sont fermés et réservent 23 cellules de hauteur. Le tir au plafond à 90° et à pleine puissance laisse le sol intact. Le hamster conserve ses 100 PV et atteint la surface en un saut. Le cas d’un rebord occupé est testé séparément.
- Un impact contre la paroi gauche ou droite, à cinq cellules du centre du hamster, lui enlève 47 PV par effet de souffle. Le tireur termine à 53 PV. Le test vérifie la cause et le montant des dégâts.
- Un premier projet Compose a démarré avec le catalogue précédent (deux objets). Après arrêt sans suppression des volumes, la mise à jour applique la deuxième migration. PostgreSQL contient les deux migrations, les quatre cartes et les trois objets. Le redémarrage ne duplique pas les données.
- Sur un clone Git propre et autonome, `GAME_SEED=5 docker compose up --build -d --wait` a démarré PostgreSQL, Redis et l’API avec des volumes vierges. La sonde de disponibilité est passée au vert. Les cinq tests de `npm run test:integration` ont réussi.
- Le [test de conformité du protocole](https://github.com/MatthieuWevox/retro-hamsters-protocol/blob/97b85c00be07407e48e70d76ac3230ac9af4e524/checks/live.mjs) est passé en surface et en terrier. Dans les deux cas, les 15 routes, 21 messages et trois canaux sont conformes.
- Deux navigateurs Chromium indépendants ont joué un duel avec un départ souterrain. Les deux écrans ont affiché la victoire de Léa, avec 20 PV contre 0. La sortie du terrier a également été vérifiée sur l’autre écran et après rechargement.

Pour reproduire le départ en terrier, utiliser la graine et les réglages du [guide](../README.md#organisation-et-choix-v1). Les essais utilisent les services réels sur la même machine. Le matériel étudiant physique reste à tester en salle.

---

# Archive de la recette initiale · Protocole 1

Les résultats, écrans et réserves indiqués ci-dessous décrivent la version antérieure à la mise à jour.

## Installation autonome

Validation sous Linux avec Docker 29.9.2, Compose 2.40.3 et BuildKit. Le premier essai a inclus une reconstruction sans cache. Après correction des compteurs de fréquence, un second clone Git de la branche `feat/retro-hamsters-v1`, sans modification ni fichier `.env`, a servi à la recette. Le dossier parent ne contenait que le dépôt serveur. Compose a créé un nouveau réseau et trois volumes vierges.

```sh
git status --porcelain
docker compose up --build
```

Dans un second terminal, depuis le même clone, les commandes suivantes ont contrôlé les quatre services.

```sh
docker compose ps -a
curl -fsS http://127.0.0.1:3100/health/live
curl -fsS http://127.0.0.1:3100/health/ready
```

| Service | Observation |
|---|---|
| `initialize` | Sortie 0. Génération automatique des deux secrets indépendants. |
| `postgres` | PostgreSQL 17.12 disponible. Catalogue migré, objets, règles et quatre profils contrôlés par SQL. |
| `redis` | Redis 8.12.2 disponible avec authentification. |
| `api` | Node.js 24.24.0 disponible. Les deux sondes ont renvoyé HTTP 200 et `{"ok":true}`. |

Les images et le registre npm étaient accessibles depuis l’environnement de construction. Le certificat public du proxy local était fourni via le mécanisme de construction documenté dans le [README](../README.md). La validation TLS est restée active. Le démarrage de l’API ne dépend ni de Node.js sur l’hôte ni des deux autres dépôts.

## Moteur et temps contrôlé

Après démarrage, Node.js 24.22.3 et npm 11.19.1 sur l’hôte ont servi aux tests du code.

```sh
npm ci
npm audit
npm run typecheck
npm run build
npm test
npm run test:integration
```

Typage et compilation réussis. L’audit npm a signalé zéro vulnérabilité connue au moment de la recette. Les **26 tests locaux** ont réussi.

| Vérification | Méthode et résultat |
|---|---|
| Départs | 864 configurations, soit quatre tailles × trois effectifs de joueurs × quatre effectifs de hamsters × 18 graines. Tous les personnages sont vivants, sur support et sans chevauchement. |
| Manches | 64 parties simulées jusqu’au résultat avec vérification des collisions, des PV et de la terminaison. |
| Tours et terrain | Rotation 1, 2, 3, 1, saut du numéro 2 éliminé, dernier numéro préservé. Stock partagé, vent, obstacles, déplacements, chutes, sorties, cratères et instantanés immuables vérifiés. |
| Temps | Échéance à 60 s, absence à 15 s, gel des deux horloges, pause différée hors tour, résolution avant attente et nettoyage après 10 min sans joueur. Retrait collectif à 30 min actives, une fois par nouveau tour, avec victoire ou égalité. |
| Remplacement | Avec horloge contrôlée et actions du moteur, Hugo reprend la place de Léa, son hamster nº 2 à 43 PV et ses 17 s. Ancien accès refusé. Priorité au titulaire s’il revient le premier. |
| Commandes | Doublon sans nouvel effet, conflit de contenu, refus métier stable, changement de jeton et perte de la réponse HTTP de reprise. |
| API en mémoire | Validation stricte des corps et du catalogue, limites de taille, refus des interactions spectateur. Après saturation des 2 400 demandes communes, les contrôles d’accès, la présence et les sondes restent disponibles. |

Les périodes de 30 minutes et de 10 minutes ont été avancées avec l’horloge injectée. La minute de jeu et les pertes de présence ont aussi été observées en temps réel dans Chromium.

## Services réels et contrat

Les **4 tests d’intégration** de [live.integration.ts](../test/live.integration.ts) sont passés sur cette pile. Le script interroge PostgreSQL via Compose, lit les données exposées par l’API, utilise des identifiants Redis de rôles différents et valide les échanges par schéma. Les abonnements non autorisés, la perte du dernier événement et la révocation des accès ont été exercés. Deux demandes concurrentes de confirmation de remplacement n’ont obtenu qu’une seule place.

Un nouvel essai depuis l’archive décompressée a révélé une course dans le test de tir. La trajectoire arrivait parfois avant l’état correspondant, et le test lisait encore le déplacement précédent. Le contrôle attend désormais les deux messages de la révision annoncée par l’API et utilise l’échéance de résolution fournie. Il a réussi 12 fois de suite sur les services réels. Les quatre intégrations sont ensuite repassées ensemble.

Le dépôt du protocole a exécuté `npm run generate` sans écart Git, `npm test` (6 tests), `npm run validate` (42 objets fictifs) et `npm run test:live` sur ce serveur. Les 15 opérations HTTP, leurs limites et 13 messages sur les trois canaux ont été contrôlés. Les types des trois clones et les deux copies du schéma JSON ont été comparés octet pour octet.

### Vérification manuelle sur deux postes

Suivre [le parcours LAN](../README.md#jouer-à-deux-sur-le-lan). L’hôte publie le client et sa passerelle sur TCP 5173. Depuis le deuxième poste, saisir l’adresse IPv4 de l’hôte. Vérifier la même annonce de tour, le déplacement de chaque équipe, les PV après chaque tir, puis le même vainqueur. Les adresses de l’API et de Redis peuvent rester sur la boucle locale si la passerelle tourne sur l’hôte.

## Redémarrage, navigateur et réseau

Après la recette des interruptions, la pile a été reconstruite à partir de ses volumes et de ses images déjà présentes, avec les commandes suivantes.

```sh
docker compose down
docker compose up --pull never --no-build -d --wait
curl -fsS http://127.0.0.1:3100/health/ready
npm run test:integration
```

Le lancement n’a nécessité ni téléchargement ni nouvelle compilation. Le catalogue comptait toujours une configuration, deux objets et quatre cartes. Les quatre intégrations sont repassées.

Depuis le dépôt web, `npm ci` et `npm start` ont installé et lancé l’adaptateur et les écrans. Les 17 scénarios Playwright ont réussi. Deux Chromium indépendants ont joué le duel de livraison sur un LAN virtuel. Le premier utilisait la boucle locale. Le second s’exécutait dans un conteneur temporaire avec sa propre adresse et joignait l’IPv4 de l’hôte. Après deux déplacements et cinq tirs depuis l’interface, les deux instances affichaient « Victoire de Léa ! », 20 PV contre 0, au tour 5. Les deux retours à l’accueil ont réussi. Le compte rendu `docs/RECETTE.md` du dépôt web décrit aussi une manche de 17 tours avec les valeurs par défaut, une partie à quatre remportée par Milo et une égalité.

Le test `npm run test:recovery` a vérifié deux passerelles distinctes, la coupure de Redis au cours d’un tour, la récupération par HTTP et la perte des parties au redémarrage de l’API. Les sessions ont reçu le nouveau terrain sans double consommation. Les deux scénarios ont réussi. La création après redémarrage a fonctionné.

Une première arrivée de 64 observateurs suivie d’une seconde salle de 32 a révélé une saturation du quota commun. Les vérifications d’accès disposent désormais d’un compteur indépendant, de même que les battements et les sondes. La passerelle reconnaît les arrivées simples sur deux révisions consécutives. Le test `npm run test:audience` a rejoué ces groupes avec succès, y compris le passage en privé et les révocations.

## Portée de la vérification

Essais sur Chromium et un réseau local virtualisé, sans deuxième ordinateur physique ni terminal historique. Le rendu monochrome du protocole utilise des exemples fictifs. L’exercice des 96 observateurs successifs mesure un parcours précis. Il ne garantit pas la capacité maximale du matériel de la salle. Le réseau local doit être de confiance. La V1 ne conserve pas les parties au redémarrage du moteur.
