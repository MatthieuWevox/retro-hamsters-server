# Retro Hamsters sur Scaleway · DEV1-S à Paris

Cette procédure installe une instance de test avec le client web et le serveur du jeu. Elle suppose une VM Ubuntu neuve, un sous-domaine que vous gérez, un poste avec SSH et SCP et l’archive privée `retro-hamsters-dev1.tar.gz`. Remplacez `203.0.113.10` par **l’IPv4 de la VM** et `jeu.example.org` par **votre nom DNS**. Les adresses de documentation ne fonctionnent pas telles quelles.

**L’archive contient du code et des visuels privés.** Gardez-la hors du répertoire web. Aucune clé GitHub, aucun dépôt du protocole et aucun paquet Node ne sont à installer sur la VM. Docker télécharge les images et les paquets nécessaires à la construction.

## 1. Créer l’instance

Dans la [console Scaleway](https://console.scaleway.com/instance/servers/create), sélectionnez le projet et la région Paris.

| Réglage | Choix pour les essais |
|---|---|
| Zone et type | FR-PAR-2, DEV1-S, 2 vCPU partagés, 2 Gio. FR-PAR-1 convient aussi si le type y est disponible. |
| Image | Ubuntu 24.04 LTS x86-64, installation standard |
| Disque système | 20 Go SSD persistants, local ou Block Storage. Un seul disque suffit. |
| Réseau | Une IPv4 publique flexible. Cette configuration utilise IPv4. |
| Connexion | Importer la clé SSH **publique** de l’administrateur. La clé privée reste sur son poste. |
| Facturation | Vérifier le total avec IPv4 et disque avant de confirmer. L’arrêt de la VM laisse ces deux ressources facturées. |

Créez un groupe de sécurité **avec suivi de connexion**. Autorisez les sorties pour les mises à jour, les téléchargements, le DNS et les certificats. Appliquez les règles entrantes suivantes, puis bloquez le reste. Vérifiez la règle SSH avant de rattacher le groupe à la VM.

| TCP entrant | Source | Rôle |
|---|---|---|
| 22 | Votre IPv4 publique d’administration avec le suffixe /32 | SSH et SCP |
| 80 | 0.0.0.0/0 | Validation du domaine et redirection vers HTTPS |
| 443 | 0.0.0.0/0 | HTTPS et WebSocket sécurisé. Caddy filtre les IP des testeurs. |

Gardez fermés 2019, 3100, 5173, 5432 et 6379. Aucun port UDP n’est nécessaire au jeu. Docker ne publie que les ports TCP 80 et 443 de Caddy. Les noms `api`, `web`, `redis` et `postgres` appartiennent au réseau Docker.

## 2. Faire pointer le DNS

Chez le gestionnaire de votre domaine, créez un enregistrement **A** pour `jeu` avec l’IPv4 flexible de la VM. Un TTL de 300 secondes convient pendant les essais. Laissez le DNS en mode direct, sans proxy CDN ni enregistrement AAAA sur ce nom. La restriction des testeurs utilise l’adresse de connexion directe à Caddy.

Depuis le poste, vérifiez que le nom renvoie uniquement l’IPv4 de la VM. Attendez la propagation avant de démarrer la pile.

```sh
nslookup jeu.example.org
```

## 3. Transférer l’archive et installer Docker

Dans le dossier de téléchargement sur le poste, vérifiez le fichier de contrôle si fourni. Sur macOS, utilisez `shasum -a 256 -c retro-hamsters-dev1.tar.gz.sha256`.

```sh
sha256sum -c retro-hamsters-dev1.tar.gz.sha256
VM=203.0.113.10
scp retro-hamsters-dev1.tar.gz retro-hamsters-dev1.tar.gz.sha256 root@"$VM":/root/
ssh root@"$VM"
```

Si votre clé ne porte pas le nom par défaut, ajoutez `-i ~/.ssh/votre_cle` à SCP et SSH. Vérifiez l’empreinte de l’hôte à la première connexion. Les commandes suivantes s’exécutent en tant que root sur **la VM**.

```sh
cd /root
sha256sum -c retro-hamsters-dev1.tar.gz.sha256
```

En cas d’échec, interrompez l’installation et vérifiez le transfert. Sur une VM Ubuntu 24.04 vierge, installez Docker depuis son [dépôt officiel](https://docs.docker.com/engine/install/ubuntu/). Si Docker est déjà installé, vérifiez sa version et la disponibilité de Compose et Buildx. Cette pile utilise Docker Engine 25 ou plus récent et le plugin Compose v2.24.4 ou plus récent pour la fusion des fichiers YAML.

```sh
apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker version
docker compose version
docker buildx version
```

## 4. Démarrer le jeu

```sh
install -d -m 0700 /opt/retro-hamsters/r1
tar -xzf /root/retro-hamsters-dev1.tar.gz -C /opt/retro-hamsters/r1
cd /opt/retro-hamsters/r1/retro-hamsters-server
cat ../VERSIONS.txt
./deploy/scaleway init jeu.example.org
./deploy/scaleway up
./deploy/scaleway ps
```

**Accès initial.** Depuis une session SSH IPv4 directe, `init` autorise l’adresse publique du poste connecté. Si le navigateur utilise une autre adresse, si vous passez par un bastion ou si vous n’avez pas de session SSH directe, indiquez dès l’initialisation les IP publiques des postes de test, par exemple `./deploy/scaleway init jeu.example.org 192.0.2.15 198.51.100.27`. Pour ouvrir volontairement le jeu à tous, utilisez `./deploy/scaleway init jeu.example.org --public`. L’ouverture publique est déconseillée pendant les essais.

Choisissez **une seule** initialisation. Elle crée `deploy/.env` et refuse d’écraser un fichier existant. Pour modifier ensuite les accès, éditez ce fichier. Gardez une adresse par poste ou un réseau CIDR, séparés par des espaces dans `RH_ALLOWED_IPS`. Relancez `./deploy/scaleway up`. Une modification de Caddy peut reconnecter les navigateurs.

Le lanceur valide la configuration Caddy et construit les images API et web l’une après l’autre pour limiter le pic mémoire. Il attend les sondes de santé. Cinq services doivent être actifs. Le service ponctuel `initialize` termine avec le code 0 après la création des secrets. Les données de PostgreSQL, les secrets et les certificats sont dans des volumes Docker. Le projet Compose porte le nom stable `retro-hamsters-online`.

## 5. Contrôler le déploiement

Sur la VM, depuis le dossier serveur, vérifiez l’API, sa connexion à PostgreSQL et Redis, la passerelle, la page d’accueil et Caddy.

```sh
./deploy/scaleway check
./deploy/scaleway logs --tail 40 caddy
```

Caddy demande et renouvelle automatiquement le certificat public. Son démarrage peut précéder la première émission. Depuis un **poste autorisé**, contrôlez le certificat et la redirection, sans désactiver la validation TLS.

```sh
curl -I http://jeu.example.org/
curl -fsS https://jeu.example.org/health
```

La première réponse doit rediriger vers HTTPS avec le statut 308. La deuxième doit retourner `{"ok":true}`. Ouvrez ensuite `https://jeu.example.org` dans deux profils de navigateur. Créez un duel, rejoignez-le, confirmez les deux joueurs et jouez un tour. Vérifiez que le tour change sur les deux écrans. Dans l’onglet Réseau, la connexion `wss://jeu.example.org/stream` doit obtenir le statut 101. Depuis une autre IP non autorisée, la réponse attendue en HTTPS est 403.

## 6. Exploiter, sauvegarder et mettre à jour

Depuis le dossier `retro-hamsters-server` de la version active, utilisez toujours le lanceur. La commande `docker compose up` seule lance la pile locale.

```sh
./deploy/scaleway ps
./deploy/scaleway logs --tail 60 api web caddy
./deploy/scaleway stats --no-stream
df -h /
docker system df
```

Les services persistants utilisent `restart: unless-stopped` et leurs journaux sont plafonnés. Gardez plusieurs Go libres avant une compilation. Mettez régulièrement à jour Ubuntu et les images, y compris le numéro de version de Caddy dans `deploy/compose.yaml`.

**Planifiez les opérations entre deux parties.** Le redémarrage de l’API efface les parties et sessions en mémoire. Le catalogue des cartes et les règles résident dans PostgreSQL. Pour arrêter la pile en conservant ses données, utilisez `./deploy/scaleway down`. Évitez `down -v`, qui supprime aussi les secrets et les certificats. Pour réduire le coût du calcul entre deux séances, éteignez l’instance via Scaleway. Si vous avez arrêté la pile avec `down`, relancez-la avec `./deploy/scaleway up` au retour.

### Sauvegarde

```sh
cd /opt/retro-hamsters/r1/retro-hamsters-server
umask 077
install -d -m 0700 /opt/retro-hamsters/backups
./deploy/scaleway backup > /opt/retro-hamsters/backups/avant-r2.sql
cp deploy/.env /opt/retro-hamsters/backups/avant-r2.env
```

Vérifiez que la commande de sauvegarde termine sans erreur. Copiez ces fichiers hors de la VM de façon sécurisée. Pour vérifier le SQL, restaurez-le dans une **nouvelle base vide**. La commande suivante laisse la base utilisée par le jeu intacte. Changez le nom de la base de vérification à chaque nouvel essai.

```sh
./deploy/scaleway exec -T postgres createdb -U hamsters verification_r2
./deploy/scaleway exec -T postgres psql -X -U hamsters -d verification_r2 -v ON_ERROR_STOP=1 < /opt/retro-hamsters/backups/avant-r2.sql
./deploy/scaleway exec -T postgres psql -U hamsters -d verification_r2 -c 'SELECT count(*) FROM maps'
```

### Nouvelle version

Transférez la nouvelle archive et son fichier de contrôle avec SCP, puis vérifiez l’empreinte comme à l’étape 3. Conservez `r1`. Une nouvelle version doit toujours réunir les deux dépôts compatibles.

```sh
install -d -m 0700 /opt/retro-hamsters/r2
tar -xzf /root/retro-hamsters-dev1.tar.gz -C /opt/retro-hamsters/r2
cd /opt/retro-hamsters/r2/retro-hamsters-server
cp /opt/retro-hamsters/r1/retro-hamsters-server/deploy/.env deploy/.env
cat ../VERSIONS.txt
./deploy/scaleway up
./deploy/scaleway check
```

Les deux versions utilisent le même projet Compose et les mêmes volumes. Vérifiez le site depuis un poste autorisé avant de retirer la version précédente. Pour revenir au code de `r1` avec un catalogue compatible, réexécutez depuis l’ancienne version les commandes suivantes.

```sh
cd /opt/retro-hamsters/r1/retro-hamsters-server
./deploy/scaleway up
./deploy/scaleway check
```

Une migration incompatible nécessite une restauration du catalogue correspondant avant de redémarrer l’ancienne API. Ne réinjectez pas un export SQL directement dans une base déjà remplie.

### Préparer une archive à partir des dépôts privés

Sur un poste de développement avec Git, Bash et tar, placez les dossiers `retro-hamsters-server` et `retro-hamsters-web` côte à côte. Vérifiez les révisions choisies et enregistrez les modifications. Depuis leur dossier parent, lancez le script fourni. Il utilise les commits des deux dépôts et exclut le fichier local de configuration, les répertoires Git, les dépendances installées et les captures de test.

```sh
cd retro-hamsters-server
archive=$(./deploy/package) &&
  cp "$archive" ../retro-hamsters-dev1.tar.gz &&
  cd .. &&
  sha256sum retro-hamsters-dev1.tar.gz > retro-hamsters-dev1.tar.gz.sha256
```

## 7. Diagnostic

| Symptôme | Vérification |
|---|---|
| HTTPS indisponible | Vérifier les enregistrements A et AAAA, les règles 80 et 443, la présence d’un autre serveur web et les journaux de Caddy. Attendre la propagation DNS avant une nouvelle tentative. |
| Accès refusé, HTTP 403 | Vérifier l’IPv4 publique actuelle du testeur et `RH_ALLOWED_IPS` dans `deploy/.env`. Relancer `./deploy/scaleway up`. Ne pas placer un proxy supplémentaire devant Caddy avec cette configuration. |
| Page chargée mais flux interrompu | Vérifier `/stream` sur le même domaine et les journaux `web`, `redis` et `api`. Aucun accès direct à Redis depuis le navigateur n’est requis. |
| Erreur YAML sur `!reset` | Mettre à jour Docker Compose. Les instructions de suppression des ports locaux font partie de l’isolation réseau. |
| Compilation interrompue | Vérifier `free -h`, `df -h /` et `docker system df`. Utiliser le lanceur pour compiler en série. Lancer Chromium et les tests Playwright depuis le poste de développement. |

Pour des adaptateurs étudiants hébergés ailleurs, prévoir un réseau privé ou un tunnel chiffré séparé. La pile web ne publie ni les routes d’administration de l’adaptateur ni les ports internes. Une seule instance de l’API gère toutes les parties en mémoire.
