# Retro Hamsters · Serveur

*Different hardware. Same chaos.*

Serveur local de jeu au tour par tour. Deux à quatre joueurs par partie, plusieurs parties indépendantes et des adaptateurs capables de desservir plusieurs machines.

## Démarrer le développement

1. Lire [les règles du dépôt](AGENTS.md) et le [cahier des charges V1](docs/Retro-Hamsters-V1.md).
2. Préparer l’environnement commun à l’aide du [guide Codex Cloud](docs/ENVIRONNEMENT.md).
3. Pour la tâche complète, suivre [la consigne de développement](LANCER-CODEX.md).

## Cible de livraison

Une fois la V1 implémentée, `docker compose up --build` doit démarrer l’API, Redis et PostgreSQL depuis ce dépôt seul. Le navigateur et sa passerelle se lancent depuis le dépôt web. Les clients envoient les commandes par HTTP et les adaptateurs reçoivent les événements Redis.

La recette exige un duel complet entre deux navigateurs sur le serveur réel. Les deux écrans doivent annoncer le même vainqueur.

## Dépôts associés

- [Client web et adaptateur](https://github.com/MatthieuWevox/retro-hamsters-web)
- [Contrat public des adaptateurs](https://github.com/MatthieuWevox/retro-hamsters-protocol)

Ce premier dépôt de spécifications prépare le développement. Les commandes de démarrage du jeu constituent des objectifs de la V1.
