-- Pain points d'une fiche : segment de la grille et problèmes retenus. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "painSegmentId" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "painPoints" JSONB;
