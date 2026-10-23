-- Recherche Pappers / annuaire depuis « À contacter » : date de la dernière recherche. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "registryCheckedAt" TIMESTAMP(3);
