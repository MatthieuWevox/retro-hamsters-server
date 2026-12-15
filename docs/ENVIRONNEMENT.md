# Préparer une seule tâche pour les trois dépôts

Dans Codex, choisir **Work in → Cloud → Select environment → Create environment**. Ajouter les trois dépôts de MatthieuWevox sur la base de `main`.

- `retro-hamsters-server` contient le cahier des charges et les consignes générales.
- `retro-hamsters-web` contient les parcours et la maquette.
- `retro-hamsters-protocol` est public. Il ne contient que les informations destinées aux développeurs d’adaptateurs.

## Préparation de l’environnement

Choisir **Get started** et transmettre ce message dans la conversation de configuration.

> Prépare uniquement l’environnement de développement Retro Hamsters. Vérifie que les trois dépôts sont présents avec leurs AGENTS.md. Ils ne contiennent pour l’instant que les documents de conception et la maquette. Prépare Node.js LTS, npm, PostgreSQL, Redis et Chromium pour Playwright avec ses bibliothèques système. Vérifie que la tâche pourra installer les paquets npm nécessaires une fois les manifestes créés. Vérifie la disponibilité de Docker Compose et du moteur Docker avec docker compose version et docker info. Si le moteur est indisponible, prépare le démarrage direct de PostgreSQL et Redis et vérifie leur disponibilité. Donne les versions, les tests effectués et les limites. N’implémente pas encore le jeu.

Les manifestes npm seront créés lors du développement. Ne pas lancer `npm ci` dans un répertoire sans manifeste et fichier de verrouillage. Prévoir l’accès aux sources de dépendances nécessaires pour cette première tâche. Aucune clé de production requise.

Vérifier le compte rendu, enregistrer les changements puis cliquer sur **Publish**. La publication prépare l’environnement de travail. Elle ne déploie pas le jeu.

## Consigne à coller dans Start a new task

> Lis les trois AGENTS.md et exécute intégralement retro-hamsters-server/LANCER-CODEX.md dans les trois dépôts. Développe la V1 jouable et teste un duel réel jusqu’au même vainqueur dans deux navigateurs. Livre les changements par dépôt, les commandes de démarrage et le bilan des tests réellement exécutés.

## Vérification de la livraison

Suivre la [recette V1](Retro-Hamsters-V1.md#8-recette-et-preuves-attendues). Si le moteur Docker était indisponible dans le cloud, vérifier aussi le lancement depuis un clone propre avec `docker compose up --build` sur un poste équipé. Vérifier le LAN avec un second poste en utilisant l’adresse de l’hôte.

[Guide Codex Cloud](https://learn.chatgpt.com/docs/environments/cloud-environments)
