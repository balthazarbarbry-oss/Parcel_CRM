#!/bin/sh
# Déménagement de la base de production vers une nouvelle base vide (ex. un projet Supabase en us-east-2, près des serveurs Netlify).
# L'ancienne base n'est jamais modifiée : elle est seulement lue (sauvegarde), puis la nouvelle est créée par les migrations et remplie.
# Prérequis : .env.new-db avec DATABASE_URL et DIRECT_URL de la nouvelle base (Supabase › Connect › ORMs › Prisma). Ce fichier, comme
# .env.production-db, ne part jamais sur GitHub (.env* est ignoré).
# Usage : sh scripts/move-db.sh
cd "$(dirname "$0")/.." || exit 1
[ -f .env.production-db ] || { echo "Fichier .env.production-db introuvable."; exit 1; }
[ -f .env.new-db ] || { echo "Crée d'abord .env.new-db avec DATABASE_URL et DIRECT_URL de la nouvelle base."; exit 1; }

# Les deux fichiers ne doivent pas viser la même base (on écrirait dans l'ancienne).
host() { sed -nE 's/^DIRECT_URL="?[a-z]+:\/\/([^:@]*)[^@]*@([^/?"]*).*/\1@\2/p' "$1"; }
[ -n "$(host .env.new-db)" ] || { echo "DIRECT_URL introuvable dans .env.new-db."; exit 1; }
[ "$(host .env.new-db)" != "$(host .env.production-db)" ] || { echo "La nouvelle base est la même que l'ancienne : arrêt."; exit 1; }

FILE="demenagement-$(date +%Y%m%d-%H%M).json.gz"
echo "1/3 Sauvegarde de la base actuelle (lecture seule) dans $FILE"
sh scripts/with-prod-db.sh node scripts/db-backup.mjs dump "$FILE" || exit 1

echo "2/3 Création des tables dans la nouvelle base (migrations)"
( set -a; . ./.env.new-db; set +a; npx prisma migrate deploy ) || exit 1

echo "3/3 Copie des données dans la nouvelle base"
# Connexion directe (DIRECT_URL) : la copie se fait en une seule transaction, mieux sans le pooler.
( set -a; . ./.env.new-db; set +a; DATABASE_URL="$DIRECT_URL" node scripts/db-backup.mjs restore "$FILE" --production ) || exit 1

echo "Terminé : les lignes copiées par table sont listées ci-dessus. La sauvegarde reste dans $FILE (à garder hors de GitHub)."
