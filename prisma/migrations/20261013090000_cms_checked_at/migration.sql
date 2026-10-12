-- Dernière recherche automatique de la plateforme (CMS) sur le site d'une fiche : évite de réanalyser sans fin les sites dont la plateforme est introuvable.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "cmsCheckedAt" TIMESTAMP(3);
