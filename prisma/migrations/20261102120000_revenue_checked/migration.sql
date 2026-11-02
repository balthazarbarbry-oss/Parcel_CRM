-- Recherche approfondie du CA des fiches sans CA (Tri › Tier et Résultat) : date de la dernière recherche, vide = jamais faite.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "revenueCheckedAt" TIMESTAMP(3);
