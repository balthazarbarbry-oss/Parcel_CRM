#!/bin/sh
# Déménagement de la base de production vers une autre base (ex. un projet Supabase dans une autre région).
# L'ancienne base n'est jamais modifiée : elle est seulement lue (sauvegarde), puis la nouvelle est créée par les migrations et remplie.
# Prérequis : .env.new-db avec DATABASE_URL et DIRECT_URL de la nouvelle base (Supabase › Connect › ORMs › Prisma). Ce fichier, comme
# .env.production-db, ne part jamais sur GitHub (.env* est ignoré).
# Usage : sh scripts/move-db.sh            (nouvelle base vide)
#         sh scripts/move-db.sh --vider    (base qui contient déjà des tables du CRM, ex. un ancien projet : ses tables sont vidées, puis
#                                           mises à jour par les migrations, avant la copie ; les fichiers stockés du projet ne sont pas touchés)
cd "$(dirname "$0")/.." || exit 1
[ -f .env.production-db ] || { echo "Fichier .env.production-db introuvable."; exit 1; }
[ -f .env.new-db ] || { echo "Crée d'abord .env.new-db avec DATABASE_URL et DIRECT_URL de la nouvelle base."; exit 1; }

# Les deux fichiers ne doivent pas viser la même base (on écrirait dans l'ancienne) : ni la même adresse, ni le même projet Supabase
# (un projet se joint par plusieurs adresses : connexion directe, pooler).
host() { sed -nE 's/^DIRECT_URL="?[a-z]+:\/\/([^:@]*)[^@]*@([^/?"]*).*/\1@\2/p' "$1"; }
# Projet Supabase (utilisateur postgres.<projet> du pooler, ou hôte db.<projet>.supabase.co) ; ailleurs, l'adresse.
ref() {
  r=$(sed -nE 's/^DIRECT_URL="?[a-z]+:\/\/postgres\.([a-z0-9]+)[:@].*/\1/p; s/^DIRECT_URL="?[a-z]+:\/\/[^@]*@db\.([a-z0-9]+)\.supabase\.co.*/\1/p' "$1" | head -1)
  echo "${r:-$(host "$1")}"
}
[ -n "$(host .env.new-db)" ] || { echo "DIRECT_URL introuvable dans .env.new-db."; exit 1; }
[ "$(host .env.new-db)" != "$(host .env.production-db)" ] && [ "$(ref .env.new-db)" != "$(ref .env.production-db)" ] || { echo "La nouvelle base est la même que l'ancienne : arrêt."; exit 1; }

RESET=""
if [ "$1" = "--vider" ]; then
  printf "La base %s va être VIDÉE : toutes les données de ses tables du CRM sont effacées (les fichiers stockés du projet ne sont pas touchés).\nTape %s pour confirmer : " "$(host .env.new-db)" "$(ref .env.new-db)"
  read -r answer
  [ "$answer" = "$(ref .env.new-db)" ] || { echo "Annulé."; exit 1; }
  RESET=1
fi

FILE="demenagement-$(date +%Y%m%d-%H%M).json.gz"
echo "1/3 Sauvegarde de la base actuelle (lecture seule) dans $FILE"
sh scripts/with-prod-db.sh node scripts/db-backup.mjs dump "$FILE" || exit 1

if [ -n "$RESET" ]; then
  echo "2/3 Nouvelle base vidée, puis tables mises à jour (migrations)"
  ( set -a; . ./.env.new-db; set +a; DATABASE_URL="$DIRECT_URL" node scripts/db-backup.mjs empty --production ) || exit 1
else
  echo "2/3 Création des tables dans la nouvelle base (migrations)"
fi
( set -a; . ./.env.new-db; set +a; npx prisma migrate deploy ) || exit 1

echo "3/3 Copie des données dans la nouvelle base"
# Connexion directe (DIRECT_URL) : la copie se fait en une seule transaction, mieux sans le pooler.
( set -a; . ./.env.new-db; set +a; DATABASE_URL="$DIRECT_URL" node scripts/db-backup.mjs restore "$FILE" --production ) || exit 1

echo "Terminé : les lignes copiées par table sont listées ci-dessus. La sauvegarde reste dans $FILE (à garder hors de GitHub)."
