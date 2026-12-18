# Consignes pour le serveur

Lire [le cahier des charges](docs/Retro-Hamsters-V1.md) et [la consigne de développement](LANCER-CODEX.md) pour la V1 complète. Les sections 1 à 5 définissent les règles. Les valeurs de la section 6 sont les choix par défaut. Consigner les ajustements et vérifier le contrat proposé en section 7 avec les deux autres dépôts.

## Architecture

- Démarrer avec TypeScript, Node.js LTS et Fastify. Isoler moteur de jeu, horloge, génération aléatoire, API et publication. Rendre l’horloge et la graine contrôlables dans les tests.
- Traiter les commandes séquentiellement par partie. Le serveur décide de la validité, du temps et du résultat. Garantir l’attribution atomique d’une place et l’idempotence des commandes.
- Une partie possède une instance unique, un état et une révision. Restaurer les clients via un instantané HTTP cohérent. Redis Pub/Sub transporte les événements éphémères. Conserver les parties et sessions en mémoire et les catalogues dans PostgreSQL.
- Limiter chaque adaptateur aux canaux autorisés et révoquer ses droits lors du nettoyage. Éviter les secrets dans les journaux, les événements ou les exemples. Refuser les interactions des spectateurs côté serveur.
- Garder le déploiement autonome. Un clone de ce seul dépôt doit démarrer avec `docker compose up --build`. Aucune dépendance à un dossier voisin, y compris pour les schémas ou les images.

## Validation

Documenter compilation, installation et tests dans le README. Tester les règles avec horloge contrôlée, l’intégration HTTP/Redis/PostgreSQL et la conformité au contrat public. Exécuter la recette de la section 8 avec le client web. Fournir les résultats réels, la procédure LAN et les limites restantes. Ne pas recopier le cahier des charges privé dans le dépôt public.

## Livraison coordonnée

Pour chaque évolution de Retro Hamsters, mettre à jour ensemble le serveur, le protocole et le client web. Vérifier la concordance des schémas et des types, exécuter les tests des trois dépôts et jouer un duel réel jusqu’au résultat. Après validation, fusionner les branches de travail sur `main` via des demandes de fusion dans les trois dépôts.
