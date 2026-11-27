-- « À recontacter » (statut STANDBY) : chaleur du client (1 à 5) et résumé de la situation.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "warmth" INTEGER;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "recontactSummary" TEXT;
