-- Séquence automatique des petits Shopify (niveau C) : nombre de mails envoyés, début, prochain envoi. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "autoStep" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "autoStartedAt" TIMESTAMP(3);
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "autoNextAt" TIMESTAMP(3);
