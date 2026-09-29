#!/bin/sh
# Lance le CRM sur la base de test locale (node scripts/testdb.mjs doit tourner).
# Les variables vides désactivent SMTP, Google et le stockage : aucun envoi réel possible.
cd "$(dirname "$0")/.." || exit 1
export DATABASE_URL="postgresql://postgres:postgres@localhost:54329/crm_test"
export DIRECT_URL="$DATABASE_URL"
export SMTP_HOST="" SMTP_USER="" SMTP_PASS="" SMTP_FROM=""
export GOOGLE_CLIENT_ID="" GOOGLE_CLIENT_SECRET="" GOOGLE_MAIL_CLIENT_ID="" GOOGLE_MAIL_CLIENT_SECRET=""
export SUPABASE_URL="" SUPABASE_SERVICE_ROLE_KEY=""
export SESSION_SECRET="${SESSION_SECRET_TEST:-local-test-secret-not-for-production}"
exec npx next dev -p 3100
