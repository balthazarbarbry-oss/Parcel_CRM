-- Niveau de prospection des entreprises (A appels + mails, B mails, C hors prospection), calculé par le CRM (lib/tier.ts) à l'ouverture
-- des Listes et du cockpit, et chaque nuit. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "tier" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "tierAt" TIMESTAMP(3);
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "tierLocked" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "Company_tier_idx" ON "Company"("tier");
