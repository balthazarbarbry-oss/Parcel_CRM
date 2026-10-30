-- Clients : dates du cycle propres à un client (imprévu, latence). Vide : cycle standard de son Tier.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "clientPlan" JSONB;
