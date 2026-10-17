-- Prospection des fiches A : recherche automatique du dirigeant, lien de démo sur leur catalogue, personnalisation des mails par l'IA. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "deciderCheckedAt" TIMESTAMP(3);
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "demoUrl" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "pitch" JSONB;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "pitchAt" TIMESTAMP(3);
