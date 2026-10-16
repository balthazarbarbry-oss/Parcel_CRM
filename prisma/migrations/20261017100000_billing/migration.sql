-- P&L : tarif mensuel d'un client et mois où il commence à payer (« 2026-11 »), pour la simulation du chiffre d'affaires.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "monthlyPrice" DOUBLE PRECISION;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "billingStart" TEXT;
