#!/usr/bin/env bash
# Première installation en SSH sur une VM Scaleway. Le paquet autonome ajoute
# une archive à la fin de ce fichier et renseigne bundle_sha256.
set -euo pipefail

server_rev=6824cc3f76a81c3a6321bc14eef726211d58f171
web_rev=0182e93c2b355d39211b93d6e0b9c1c54c2045a4
bundle_sha256=
root=/opt/retro-hamsters
target=$root/r1
server=$target/retro-hamsters-server
fail() { printf 'Installation interrompue. %s\n' "$*" >&2; exit 1; }

if [[ ${1:-} == --help || ${1:-} == -h ]]; then
  echo 'bash install.sh [jeu.example.org [IPv4 ou CIDR ... | --public]]'
  echo 'Sans argument, le domaine sera demandé. Accès limité par défaut à votre IPv4 SSH.'
  exit 0
fi
(( EUID == 0 )) || fail 'Lancer ce script en root.'
domain=${1:-}
if [[ -z $domain ]]; then
  read -rp 'Domaine du jeu, sans https:// (ex. jeu.mondomaine.fr) > ' domain
else
  shift
fi
domain=${domain,,}
[[ $domain == localhost || $domain =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] ||
  fail 'Indiquer un nom DNS, sans protocole, port ni chemin.'
[[ $domain != jeu.example.org ]] || fail 'Remplacer le domaine d’exemple par votre nom DNS.'
if [[ $# == 0 && ${SSH_CONNECTION:-} != *.*" "* ]]; then
  fail 'Ajouter les IPv4 des testeurs ou --public à la commande.'
fi

# Ne jamais remplacer une installation ni lancer deux procédures en parallèle.
exec 9>/run/retro-hamsters-install.lock
flock -n 9 || fail 'Une autre installation est en cours.'
[[ ! -e $target && ! -L $target ]] ||
  fail "$target existe déjà. Reprise depuis $server avec ./deploy/scaleway up"
if command -v ss >/dev/null && [[ -n $(ss -H -ltn 'sport = :80 or sport = :443') ]]; then
  fail 'Le port TCP 80 ou 443 est occupé. Vérifier le service existant avant de relancer.'
fi

. /etc/os-release
[[ $(dpkg --print-architecture) == amd64 ]] || fail 'Utiliser une VM x86-64.'
umask 022
export DEBIAN_FRONTEND=noninteractive
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/release"
archive=$scratch/release.tar.gz

if [[ -n $bundle_sha256 ]]; then
  echo 'Vérification de l’archive intégrée…'
  sed '1,/^__RETRO_HAMSTERS__$/d' "$0" | base64 -d > "$archive"
  echo "$bundle_sha256  $archive" | sha256sum -c -
fi

echo 'Préparation des paquets…'
packages=()
if [[ -z $bundle_sha256 ]] && ! command -v git >/dev/null; then
  packages+=(ca-certificates git)
fi
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 ||
   ! docker buildx version >/dev/null 2>&1; then
  case "$ID:$VERSION_ID" in
    ubuntu:22.04|ubuntu:24.04|ubuntu:26.04) packages+=(ca-certificates docker.io docker-compose-v2 docker-buildx) ;;
    debian:13) packages+=(ca-certificates docker.io docker-cli docker-compose docker-buildx) ;;
    *) fail 'Utiliser Ubuntu 24.04 LTS ou installer Docker, Compose et Buildx avant de relancer.' ;;
  esac
fi
if (( ${#packages[@]} )); then
  apt-get -o Acquire::Retries=3 update
  apt-get -o Acquire::Retries=3 -y --no-install-recommends --no-remove install "${packages[@]}"
fi

# L’installation sans archive récupère deux commits compatibles. Aucune clé
# GitHub ne doit être saisie sur le serveur.
download_repo() {
  local name=$1 rev=$2 dir=$scratch/$1
  git init --quiet "$dir"
  GIT_TERMINAL_PROMPT=0 git -C "$dir" fetch --quiet --depth=1 --no-tags \
    "https://github.com/MatthieuWevox/$name.git" "$rev" ||
    fail "Révision inaccessible dans $name. Si le dépôt est privé, utiliser le script autonome."
  git -C "$dir" checkout --quiet --detach "$rev"
  [[ $(git -C "$dir" rev-parse HEAD) == "$rev" ]] || fail "Révision inattendue de $name."
}

if [[ -z $bundle_sha256 ]]; then
  echo 'Téléchargement des deux révisions depuis GitHub…'
  download_repo retro-hamsters-server "$server_rev"
  download_repo retro-hamsters-web "$web_rev"
  package=$(cd "$scratch/retro-hamsters-server" && ./deploy/package)
  archive=$scratch/retro-hamsters-server/$package
fi
tar -xzf "$archive" -C "$scratch/release" --no-same-owner
cd "$scratch/release/retro-hamsters-server"
cat ../VERSIONS.txt
./deploy/scaleway init "$domain" "$@"

if [[ -d /run/systemd/system ]]; then
  systemctl enable --now docker
fi
engine=$(docker version --format '{{.Server.Version}}') || fail 'Le moteur Docker ne répond pas.'
compose=$(docker compose version --short)
dpkg --compare-versions "${engine#v}" ge 25 || fail 'Docker Engine 25 minimum requis.'
dpkg --compare-versions "${compose#v}" ge 2.24.4 || fail 'Mettre à jour Docker Compose (2.24.4 minimum).'
docker buildx version
./deploy/scaleway config --quiet
if [[ -n $(docker ps -aq --filter label=com.docker.compose.project=retro-hamsters-online) ]]; then
  fail 'Une pile retro-hamsters-online existe déjà. Consulter le guide de mise à jour.'
fi

if [[ $domain != localhost ]]; then
  echo "Résolution IPv4 pour $domain"
  getent ahostsv4 "$domain" | awk '$2=="STREAM" {print $1}' ||
    echo 'DNS en attente. Le certificat nécessite un enregistrement A vers cette VM.' >&2
fi
install -d -m 0700 "$root"
cd "$scratch"
mv -T release "$target"
cd -P "$server"
echo "Démarrage. En cas d’interruption, relancer depuis $server avec ./deploy/scaleway up"
./deploy/scaleway up
printf '\nServices démarrés. Accès depuis les postes autorisés sur https://%s/\n' "$domain"
echo 'Le premier certificat peut prendre quelques minutes une fois le DNS propagé.'
echo "Gestion de la pile dans $server"
echo '  ./deploy/scaleway ps'
echo '  ./deploy/scaleway logs --tail 50 caddy'
echo '  ./deploy/scaleway check'
exit 0
