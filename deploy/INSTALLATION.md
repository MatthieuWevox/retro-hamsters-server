# Installation rapide en SSH

Sur une DEV1-S neuve à Paris, choisissez **Ubuntu 24.04 LTS x86-64** et une IPv4 publique. Autorisez TCP 80 et 443 dans le groupe de sécurité, et TCP 22 depuis votre adresse d’administration. Faites pointer un enregistrement **A** vers l’IPv4 de la VM, sans proxy ni enregistrement AAAA. Les étapes 1 et 2 du [guide Scaleway](README.md) détaillent ces réglages.

## Dépôts privés

Un seul fichier suffit. Si vous avez déjà reçu `retro-install.sh`, passez directement au transfert. Pour le générer sur le poste de développement avec les deux dépôts voisins et propres, exécutez depuis le dépôt serveur sous Linux avec Bash, Git et GNU coreutils.

```sh
fichier=$(./deploy/standalone) && cp "$fichier" ../retro-install.sh
```

Le script généré contient les sources des deux révisions. Conservez-le en privé. Depuis le dossier contenant le fichier sur votre poste, transférez-le à la VM en remplaçant l’adresse d’exemple.

```sh
scp retro-install.sh root@203.0.113.10:/root/
```

Dans la session SSH root, lancez le fichier. Le script demande le domaine et prend l’IPv4 de cette connexion SSH comme première adresse autorisée.

```sh
bash /root/retro-install.sh
```

## Téléchargement direct depuis GitHub

Si les deux dépôts sont accessibles publiquement, le script léger [install.sh](install.sh) peut être téléchargé sur la VM. Utilisez l’URL brute du fichier **à la révision choisie** et vérifiez son empreinte avant de le lancer en root. Ce script récupère les deux révisions indiquées en tête de fichier. Il n’enregistre aucune clé GitHub. Les nouvelles versions autonomes utilisent directement les commits du poste de développement.

## Accès et vérifications

Pour indiquer les IP dès la première installation, lancez par exemple `bash /root/retro-install.sh jeu.mondomaine.fr 192.0.2.15 198.51.100.27` avec vos valeurs. L’option `--public` après le domaine ouvre le jeu à tous. La visibilité des dépôts GitHub et l’accès au jeu se règlent séparément.

L’installateur utilise les paquets Ubuntu pour Docker, Compose et Buildx. Il lance Caddy, l’API du jeu, le client et sa passerelle, PostgreSQL et Redis. Docker construit les images l’une après l’autre. Aucune règle SSH, DNS ou de pare-feu n’est modifiée. Depuis un navigateur autorisé, vérifiez `https://jeu.mondomaine.fr/health` puis ouvrez le site. La première émission du certificat peut prendre quelques minutes.

Le script refuse de remplacer une installation existante. Si le téléchargement ou la compilation des images s’interrompt **après** la création du dossier r1, reprenez le lancement depuis le dossier serveur.

```sh
cd /opt/retro-hamsters/r1/retro-hamsters-server
./deploy/scaleway up
./deploy/scaleway ps
./deploy/scaleway logs --tail 50 caddy
```

Pour changer les accès, modifiez `RH_ALLOWED_IPS` dans `deploy/.env` puis relancez `./deploy/scaleway up`. Le [guide complet](README.md) couvre les contrôles, les sauvegardes et le retour arrière. Les parties en mémoire sont perdues au redémarrage de l’API.
