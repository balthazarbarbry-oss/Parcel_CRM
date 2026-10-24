-- Résultat net (annuaire, quand aucun chiffre d'affaires n'est publié). Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "netIncome" DOUBLE PRECISION;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "netIncomeYear" TEXT;
