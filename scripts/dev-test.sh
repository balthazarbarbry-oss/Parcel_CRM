#!/bin/sh
# Lance le CRM sur la base de test locale (node scripts/testdb.mjs doit tourner).
# Les variables vides désactivent SMTP, Google et le stockage : aucun envoi réel possible.
cd "$(dirname "$0")/.." || exit 1
export DATABASE_URL="postgresql://postgres:postgres@localhost:54329/crm_test"
export DIRECT_URL="$DATABASE_URL"
export SMTP_HOST="" SMTP_USER="" SMTP_PASS="" SMTP_FROM=""
export GOOGLE_MAIL_CLIENT_ID="" GOOGLE_MAIL_CLIENT_SECRET=""
# Google Agenda fictif (node scripts/fake-gmail.mjs) : événements, Meet et invitations sans jamais toucher un vrai agenda.
export GOOGLE_CLIENT_ID="fake-client" GOOGLE_CLIENT_SECRET="fake-secret" GOOGLE_API_BASE="http://localhost:54330/calendar/events"
export SUPABASE_URL="" SUPABASE_SERVICE_ROLE_KEY=""
# Faux stockage des documents de mail (node scripts/fake-gmail.mjs) : dépôt direct depuis le navigateur, comme Supabase Storage.
export MAIL_STORAGE_URL="http://localhost:54330" MAIL_STORAGE_KEY="fake-storage-key"
# IA : toujours la fausse API Claude (scripts/fake-gmail.mjs), même si le terminal a ses propres variables Anthropic.
unset ANTHROPIC_API_KEY ANTHROPIC_BASE_URL
# Gmail fictif (node scripts/fake-gmail.mjs) : brouillons et lecture de boîte sans jamais toucher un vrai compte.
# Signature Gmail relue à chaque brouillon (pas de cache) pour pouvoir la changer pendant les tests.
export SIGNATURE_CACHE_MS=0
export GMAIL_API_BASE="http://localhost:54330/gmail/v1" GOOGLE_TOKEN_URL="http://localhost:54330/token"
# Faux annuaire des entreprises et faux sites e-commerce (node scripts/fake-web.mjs) : remplissage automatique de la création de fiche sans réseau réel.
export ENTREPRISES_API_BASE="http://localhost:54331" PAPPERS_API_BASE="http://localhost:54331/v2" PAPPERS_API_KEY="fake-pappers" ALLOW_PRIVATE_FETCH_PORTS="54331,54332,54333,54334,54335"
export SESSION_SECRET="${SESSION_SECRET_TEST:-local-test-secret-not-for-production}"
# Les tests enchaînent des centaines de pages : sans plus de mémoire, le serveur de développement redémarre de lui-même en pleine suite
# (« approaching the used memory threshold ») et coupe la requête en cours. 3 Go : assez pour les tests, sans saturer un Mac de 8 Go.
export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=3072"
# Le cache de développement de Turbopack grossit sans fin (14 Go constatés, disque plein) : au-delà de 3 Go, il repart de zéro.
DIST="${NEXT_DIST_DIR:-.next}"
[ -d "$DIST/dev" ] && [ "$(du -sk "$DIST/dev" | cut -f1)" -gt 3000000 ] && rm -rf "$DIST/dev" && echo "Cache de développement trop gros : vidé."
exec npx next dev -p "${PORT:-3100}"
