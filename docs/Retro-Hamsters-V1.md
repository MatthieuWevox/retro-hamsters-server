# Retro Hamsters — Cahier des charges V1

*Different hardware. Same chaos.*

**Objectif de recette** — Depuis un dépôt serveur fraîchement cloné, lancer une commande Docker Compose. Ouvrir le client web dans deux navigateurs indépendants sur le réseau local. Créer une partie, rejoindre son lobby, se déclarer prêts, jouer et obtenir le même vainqueur sur les deux écrans.

Les sections 1 à 5 consolident les décisions et les illustrent par des scénarios. La section 6 regroupe les hypothèses proposées pour les points ouverts. Les sections 7 et 8 proposent un contrat technique et les vérifications associées.

## 1. Livraison et périmètre

Retro Hamsters est un jeu original de stratégie au tour par tour. Plusieurs parties indépendantes se déroulent simultanément sur un serveur local. Les étudiants développent leurs adaptateurs et leurs clients sur le matériel de leur choix. Le client web sert à jouer immédiatement et à vérifier le protocole.

| Dépôt prévu | Contenu à livrer |
|---|---|
| `retro-hamsters-server` | Moteur, API REST, génération des cartes, publication Redis, PostgreSQL, tests et `compose.yaml` autonome |
| `retro-hamsters-web` | Interface jouable, vue spectateur, adaptateur Redis vers WebSocket, lancement et tests navigateur |
| `retro-hamsters-protocol` | Contrat d’API versionné, événements JSON, description du terrain, exemples complets et procédure de resynchronisation |

Le dépôt serveur doit démarrer seul après un clone ou un pull. Aucun autre dépôt, serveur PostgreSQL ou Redis préinstallé ne doit être nécessaire. Le client et son adaptateur se lancent séparément selon leur README. Aucun accès Internet requis pour jouer après installation des dépendances et construction des images.

**Hors V1** — Comptes permanents, restauration après redémarrage, tableau de supervision, classement, tournoi, intelligence artificielle, éditeur, replay et clients physiques développés par les étudiants. Aucun de ces éléments ne doit retarder une partie jouable.

## 2. Créer, rejoindre et lancer une partie

1. Depuis tout client, un joueur saisit son pseudo et crée une partie. Il occupe la première place et en devient le créateur.
2. Le serveur fournit un ID unique parmi les parties actives de **6 chiffres** et un mot de passe aléatoire de **4 chiffres**. Manipuler ces deux valeurs comme des chaînes pour conserver les zéros initiaux. Le créateur peut modifier le mot de passe dans le lobby.
3. Chaque nouveau joueur fournit l’ID, le mot de passe et son pseudo en une seule demande. Une partie accueille **2 à 4 joueurs** au démarrage. Une équipe correspond à un joueur. Le seul mode V1 est le chacun pour soi.
4. Dans le lobby, le créateur règle le nombre commun de hamsters par équipe, **3 par défaut**, la taille de carte et l’accès spectateur. Chaque joueur peut choisir sa couleur parmi celles proposées par le serveur. Aucune autre personnalisation.
5. Le serveur publie la palette **rouge, bleu, vert, blanc, noir, jaune, orange**. Distinguer aussi les équipes par un numéro stable pour les écrans monochromes. Donner aux personnages blancs et noirs un contour contrasté.
6. Chaque joueur, y compris le créateur, se déclare prêt. Seul le créateur peut lancer la partie et uniquement si tous les joueurs présents sont prêts. Un spectateur ne compte ni dans le quota ni dans le vote.
7. Si le créateur quitte le lobby, le premier joueur encore présent dans l’ordre d’arrivée lui succède. Quand le dernier joueur quitte le lobby, détruire la partie, ses sessions, ses temporisateurs et les droits associés. Les spectateurs ne maintiennent pas le lobby ouvert.

**Spectateurs** — Deux modes uniquement. Public par défaut avec l’ID seul. Privé avec ID et mot de passe. Le spectateur peut rejoindre une partie en cours et en observer l’état. Aucune action, aucun message, aucune emote, aucun vote. Un spectateur ne remplace jamais automatiquement un joueur absent.

## 3. Déroulement d’une manche

- Chaque hamster commence à **100 PV** et possède un numéro stable dans son équipe. L’inventaire appartient à l’équipe entière.
- À chaque tour de l’équipe, sélectionner le hamster vivant suivant le dernier qui a joué, en revenant au premier après le dernier. Le premier tour commence au premier hamster vivant. Ne jamais renuméroter les survivants.
- Le serveur accorde **60 secondes** à toutes les plateformes. Le joueur contrôle un seul hamster et peut le déplacer. Le tir valide met immédiatement fin aux entrées du joueur. Le serveur termine les effets de l’action, résout les chutes et vérifie la victoire avant d’attribuer le tour suivant. Un tir refusé ne clôt pas le tour.
- Le déplacement se limite à la marche et au saut vers la gauche ou la droite. Ces deux actions laissent la main au hamster s’il survit.
- Le **lance-roquettes** est sélectionné par défaut et ses munitions sont illimitées. Le vent dévie les roquettes. Les **grenades** sont illimitées, rebondissent et ignorent le vent. Le **pistolet** ignore le vent et dispose de **10 balles par équipe** en début de manche. L’adaptateur envoie la puissance demandée pour la roquette et la grenade dans les limites publiées. Le serveur calcule le résultat.
- La roquette explose à l’impact. Une grenade peut rebondir et rouler, puis explose à la fin de sa mèche si elle est encore en jeu. Les deux explosions creusent le terrain autour du point de détonation puis projettent les hamsters proches, tireur compris, avec un souffle court réglable par arme. La balle fait seulement reculer la cible touchée.
- Les dégâts de chute commencent dès quatre hauteurs de hamster, y compris si le sol est détruit ou si le personnage tombe après un saut ou une projection. Le serveur gère les collisions, le vent, les PV, les consommations d’inventaire et les éliminations. Un adaptateur n’a pas à reproduire la simulation.
- Après **30 minutes** de jeu, au début de chaque nouveau tour d’équipe, retirer des PV simultanément à **tous les hamsters vivants**. Un seul retrait par tour, y compris après reconnexion. Vérifier la victoire avant d’autoriser l’action suivante.
- Une équipe sans hamster vivant est éliminée. La dernière équipe en vie gagne. Afficher le même résultat à tous les participants et figer les commandes de jeu.

## 4. Déconnexion et remplacement

**La place appartient à la partie. La session appartient à la personne qui la contrôle.** Le pseudo affiché appartient à la place pendant la manche.

Lorsqu’un joueur se déconnecte pendant son tour, la partie attend. Conserver le hamster actif, les PV, les objets restants, le terrain, le temps restant et l’ordre de rotation. Un joueur qui rejoint pendant cette attente reprend la place vacante et porte le pseudo de son prédécesseur. Le serveur lui délivre une nouvelle session. Un remplaçant ne crée aucune équipe supplémentaire.

> Exemple de recette — Léa contrôle le hamster nº 2 avec 43 PV et il reste 17 secondes. Léa perd la connexion. Hugo rejoint avec l’ID, le bon code et son pseudo. Avant de confirmer, il voit « Tu reprendras la place de Léa ». Après validation, il apparaît sous le nom de Léa, garde le hamster nº 2 à 43 PV et reprend avec 17 secondes. L’ancienne session de Léa ne peut plus agir.

Distinguer une perte du flux Redis d’une disparition du joueur. Si seul le flux est coupé, l’adaptateur se réabonne et relit l’état par HTTP. La présence d’un joueur est suivie individuellement, même si plusieurs équipements ou joueurs passent par le même adaptateur.

**Redémarrage du serveur** — Aucune partie, session ou place ne revient après un redémarrage. Les clients concernés reviennent à l’accueil avec une explication. Une simple déconnexion du client, au contraire, doit permettre de récupérer la partie encore active.

## 5. Cartes, interfaces et adaptateurs

**Cartes** — Le serveur génère le terrain pour chaque partie. Quatre tailles doivent être sélectionnables, petite, moyenne, grande et géante. Une seule ambiance en V1. Séparer la géométrie jouable du thème graphique afin de pouvoir enrichir le catalogue. Le serveur doit placer tous les hamsters sur un support valide sans chevauchement ni élimination immédiate. Sur certaines cartes, un hamster commence dans une cavité entièrement fermée. Il doit pouvoir ouvrir le plafond au lance-roquettes puis sauter vers un bord à son prochain tour.

**Client web** — Reprendre l’ambiance de la maquette de référence. Deux hamsters loufoques autour d’un Minitel dans une chambre informatique des années 90. Pixel art 16 bits, logo Retro Hamsters, accents menthe, jaune et violet. Conserver le slogan validé, même si l’illustration antérieure porte une autre accroche. Utiliser des commandes HTML ou graphiques interactives. Aucun bouton factice.

L’accueil donne accès à la création, à la connexion joueur et à la vue spectateur. En partie, rendre toujours visibles le joueur et le hamster actifs, les PV, le vent, le temps restant et l’inventaire partagé. Permettre de localiser les adversaires sur une carte géante. Afficher clairement les états d’attente, de reprise et de fin.

**Adaptateurs** — Programmes indépendants en langage libre. Plusieurs instances d’un type, plusieurs machines par instance, plusieurs joueurs par machine et plusieurs parties par adaptateur. Isoler les sessions et les files de rendu. Un terminal lent ne bloque aucun autre joueur.

**Flux** — Toutes les commandes passent par l’API REST. Le moteur publie les événements éphémères sur Redis Pub/Sub. Les adaptateurs étudiants les lisent et les traduisent. Le client web utilise une passerelle pour les recevoir par WebSocket. Aucune donnée d’accès Redis dans le navigateur. L’API expose un état complet exploitable à la connexion ou après une coupure.

**Compatibilité** — Aucune résolution imposée par le Minitel. Le protocole décrit le terrain et les règles avec assez de précision pour jouer avec un affichage simplifié. Un client doit pouvoir ignorer toutes les animations, afficher uniquement l’état stable et accomplir les mêmes actions qu’un client web.

## 6. Valeurs proposées pour la première implémentation

Ces choix complètent les réponses restées ouvertes. Les centraliser dans la configuration du serveur ou du projet et les documenter. Ne pas ajouter une interface de réglage pour chacun.

| Point ouvert | Choix de départ proposé |
|---|---|
| Langage serveur | TypeScript sous Node.js avec Fastify. Java exclu. |
| Web | React, Vite et TypeScript pour les écrans. Phaser pour le terrain, les personnages et les animations. |
| PostgreSQL | Catalogue des règles, objets et profils de cartes, initialisé automatiquement. Parties et sessions en mémoire, aucun historique de joueurs. |
| Identité | Pseudo de 1 à 16 caractères, unique dans le lobby. Pas de compte. Couleurs distinctes, première couleur libre attribuée puis modifiable. |
| Lobby | De 1 à 4 hamsters par joueur. Une modification de taille ou d’effectif remet les joueurs en attente de confirmation. Le créateur fournit son pseudo à la création. |
| Ordre | Équipes dans l’ordre d’arrivée. À 60 secondes sans action finale, passer au tour suivant. Quand le seul hamster vivant d’une équipe rejoue, garder son numéro. |
| Présence | Signal toutes les 5 s par joueur, perte constatée après 15 s sans signal. Un départ explicite est immédiat. Hors tour, attendre seulement au moment où la place doit jouer. |
| Reprise | Priorité au premier arrivé entre le titulaire qui retrouve sa session et le remplaçant muni du code. Attribution atomique. Si la place est occupée, refuser la deuxième demande. Geler les deux chronos pendant l’attente. Si une animation est en cours après un tir accepté, finir sa résolution avant toute attente. Aucune exclusion automatique après 2 minutes. |
| Partie active vide | Si tous les joueurs disparaissent en cours de jeu, conserver la manche 10 minutes pour une reprise, puis nettoyer. Dans le lobby vide, nettoyage immédiat comme demandé. |
| Terrain | Tailles de départ 160 × 90, 240 × 135, 320 × 180 et 480 × 270 cellules. Moyenne par défaut. Thème « Le bureau ». Tester les 16 hamsters sur la plus petite carte. |
| Terriers | Par défaut, 30 % des cartes contiennent un terrier fermé. Ses 23 cellules libres en hauteur permettent d’ouvrir le plafond à la roquette sans perdre de PV depuis la position initiale (90°, puissance 100). Un impact proche blesse aussi le tireur. Les rebords sont à 14 cellules de hauteur. Un saut atteint 16 cellules de hauteur et parcourt jusqu’à 16 cellules horizontalement. |
| Chutes | Compter le dénivelé des pieds sans le sommet de l’arc. À partir de quatre hauteurs (32 cellules), perdre 5 PV, puis 5 PV par demi-hauteur supplémentaire complète. Sortie par le bas éliminatoire. |
| Physique | Portée du souffle de 9 cellules pour la roquette et de 11 pour la grenade. Propagation en 180 ms. Le rayon du cratère est de 11 cellules pour la roquette et de 9 pour la grenade. Recul de 3 cellules au pistolet horizontal. Mèche de 3 000 ms. |
| Mort subite | Horloge de jeu active hors pauses. Retrait de 5 PV à tous par tour. Si aucune équipe ne survit à la résolution simultanée, déclarer une égalité. |
| Inventaire | Lance-roquettes et grenade illimités. Dix balles de pistolet par équipe, sans réapprovisionnement pendant la manche. Règles d’équilibrage ludiques paramétrables, publiées dans le contrat. |
| Chat et emotes | Options secondaires pour les joueurs seulement, après validation du duel. Aucun impact sur l’état ou le chronomètre. |

## 7. Contrat minimal à produire

Le dépôt de protocole doit permettre de développer un adaptateur sans lire le code serveur. Publier les formats, unités, bornes, erreurs, exemples valides et séquences de messages. Les changements de forme de l’inventaire et des actions portent le protocole à la version 2. Les enveloppes utilisent `version: 2` et les chemins HTTP ci-dessous s’appliquent à cette version.

| Opération | Rôle |
|---|---|
| `POST /api/v2/games` | Créer avec un pseudo. Retour privé du code, de la place et de la session. |
| `POST /api/v2/games/{id}/join` | Rejoindre le lobby ou reprendre une place. Indiquer clairement le pseudo et la place effectivement attribués. |
| `POST /api/v2/games/{id}/spectate` | Vérifier le mode d’accès et créer une session de lecture seule. |
| `PATCH /api/v2/games/{id}/settings` | Réglages du créateur, y compris le code. |
| `PATCH /api/v2/games/{id}/me` | Sélection de couleur et confirmation de disponibilité. |
| `POST /api/v2/games/{id}/start` | Vérifier les droits, l’effectif et les confirmations côté serveur. |
| `POST /api/v2/games/{id}/actions` | Valider une action pour la session, la place et le tour actifs. |
| `POST /api/v2/games/{id}/heartbeat` | Confirmer la présence d’une session individuelle. |
| `POST /api/v2/games/{id}/resume` | Reprendre une session encore légitime et renouveler son accès. |
| `POST /api/v2/games/{id}/leave` | Quitter et appliquer la règle de lobby ou de manche. |
| `GET /api/v2/games/{id}/state` | Lire un instantané complet, cohérent et autorisé. |

### État et événements

- Le code à 6 chiffres sert à trouver la partie. Utiliser aussi un identifiant interne unique par création pour distinguer deux parties réutilisant le même code. Une session associe un rôle, un adaptateur et éventuellement une place. Le serveur déduit l’identité de la session.
- L’état inclut la version du protocole, l’instance de partie, sa révision, la phase, les règles résolues, les joueurs, couleurs, disponibilités, connexions, rôles publics, hamsters, inventaires, terrain courant, vent, ordre, tour, échéance, heure serveur, pause, place attendue et résultat éventuel. Exclure codes d’accès, secrets et jetons d’autrui.
- Décrire explicitement origine des coordonnées, directions, unités, arrondis, limites, cellules solides et vides, dimensions des personnages et conditions de déplacement. Fournir un encodage par segments horizontaux, un petit terrain d’exemple et sa reconstruction attendue. La graine seule ne suffit pas après modification du terrain.
- Sur `rh:game:{instanceId}:events`, publier un événement logique par révision avec type, révision, identifiant d’instance et données. Donner aux animations et messages facultatifs des canaux séparés. Une action résolue doit livrer toutes les conséquences utiles, dont les modifications du terrain. Les notes sur les pertes et les droits s’appuient sur les références Redis [Pub/Sub](https://redis.io/docs/latest/develop/pubsub/), [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/) et [modèle de sécurité](https://redis.io/docs/latest/operate/oss_and_stack/management/security/).
- Pour chaque action, utiliser `commandId`, `turnId` et une session authentifiée. Horloge serveur, contrôle de la phase et de la propriété de la place. Dédupliquer les répétitions d’une même commande et refuser le même identifiant réutilisé avec un contenu différent. Ne jamais réémettre aveuglément une commande après une coupure.
- Réponse HTTP et événement Redis peuvent arriver dans les deux ordres. L’accusé de réception ne doit pas appliquer une seconde fois la modification. Les commandes refusées produisent un motif exploitable et n’altèrent pas la partie.

### Resynchronisation

1. Après admission, s’abonner au canal autorisé, attendre la confirmation et conserver temporairement les événements reçus.
2. Charger `GET /state` et installer la révision reçue. Écarter les événements plus anciens ou déjà inclus, puis appliquer les suivants dans l’ordre.
3. En cas de trou dans les révisions ou de réabonnement, recommencer. Comparer aussi la révision renvoyée par le signal de présence pour détecter la perte du dernier événement, même sans autre activité.
4. Si l’adaptateur sert plusieurs joueurs, mutualiser l’abonnement public de la partie tout en maintenant des sessions et des sorties distinctes.

### Accès en salle

Limiter la diffusion au réseau local du test. Donner à chaque adaptateur autorisé un accès Redis en lecture restreint aux canaux de ses parties. Actualiser et révoquer ces droits lors des entrées, sorties et nettoyages. Les données privées restent sur l’API authentifiée. La simple connaissance de l’ID d’un lobby privé ne doit ouvrir ni son état HTTP ni son flux Redis. Prévoir des identifiants distincts, un réseau contrôlé et des limites de taille et de fréquence. Ne jamais consigner les mots de passe ou les jetons.

## 8. Recette et preuves attendues

**Scénario de livraison obligatoire** — Tester deux contextes navigateur isolés avec le serveur et l’adaptateur réels. Créer, rejoindre avec un code, passer prêt, lancer, déplacer, jouer chacun son tour jusqu’à obtenir un vainqueur visible et identique. Un scénario court peut utiliser un hamster par équipe et une graine reproductible. La victoire doit provenir des actions ordinaires via l’interface.

| Test complémentaire | Résultat observable |
|---|---|
| Lancement après clone | `docker compose up --build` démarre le serveur et ses dépendances. Les initialisations sont automatiques. Les instructions web fonctionnent sur un second poste. |
| Lobby | Un mot de passe débutant par zéro fonctionne. Après changement, l’ancien est refusé. Refuser le 5e joueur et tout lancement sans les droits ou sans l’accord de tous. |
| Transfert | Le prochain joueur devient créateur. Le lobby vide disparaît. |
| Tours | L’équipe A joue ses hamsters 1, 2, 3, 1. Si le 2 est éliminé, la rotation saute son numéro. Le stock reste commun. |
| Terrier | Vérifier le départ dans une cavité fermée. Ouvrir le toit avec une roquette puis rejoindre la surface en sautant. Vérifier le même terrain chez le second joueur après reconnexion. |
| Grenade | Vérifier que le sol reste intact pendant la mèche, puis que le cratère, les chutes et les dégâts sont les mêmes sur les deux écrans après une reprise. |
| Inventaire | Vérifier les deux stocks illimités et les dix balles par équipe, y compris les ratés, le refus après épuisement et la déduplication des commandes. |
| Horloges | Avec horloge de test, vérifier expiration à 60 s, pause et reprise, puis retrait collectif à partir de 30 min, sans double retrait. |
| Reprise | Reproduire le cas Léa et Hugo. Deux remplaçants simultanés ne prennent jamais la même place. L’ancien jeton est rejeté. |
| Redis coupé | Après une coupure de l’abonnement, récupérer le terrain modifié et le bon tour par HTTP, sans doublon. |
| Spectateur | Vérifier les accès public et privé, puis le refus côté serveur de toute interaction. |
| Plusieurs parties | Deux parties sur la même instance restent isolées, y compris quand elles partagent un adaptateur. |
| Redémarrage | Les parties et sessions précédentes sont inaccessibles. Une nouvelle création fonctionne. |

Le compte rendu final indique les commandes réellement exécutées, leur résultat, la procédure de test manuel sur deux postes et les limites observées. Distinguer clairement les tests simulés, les tests navigateur et ce qui reste à vérifier sur matériel historique.
