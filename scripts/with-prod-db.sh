#!/bin/sh
# Lance UNE commande sur la base de PRODUCTION, après confirmation (sauvegarde, diagnostic).
# Usage : sh scripts/with-prod-db.sh node scripts/db-backup.mjs dump sauvegarde.json.gz
# Les adresses de production sont dans .env.production-db, que rien d'autre ne charge : .env vise la base de test.
cd "$(dirname "$0")/.." || exit 1
[ -f .env.production-db ] || { echo "Fichier .env.production-db introuvable."; exit 1; }
[ $# -gt 0 ] || { echo "Usage : sh scripts/with-prod-db.sh <commande…>"; exit 1; }
printf "Commande sur la base de PRODUCTION : %s\nTape PROD pour confirmer : " "$*"
read -r answer
[ "$answer" = "PROD" ] || { echo "Annulé."; exit 1; }
set -a
. ./.env.production-db
set +a
exec "$@"
