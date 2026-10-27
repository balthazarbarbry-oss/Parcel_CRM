-- Modèles ciblés par secteur (vide = tous les secteurs). Idempotent.
ALTER TABLE "EmailTemplate" ADD COLUMN IF NOT EXISTS "sectors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
