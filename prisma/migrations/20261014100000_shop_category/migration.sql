-- Catégorie de boutique déduite de la page d'accueil du site (boutiques PrestaShop sans secteur) : la valeur, et la date de la dernière lecture
-- (reconnue ou non, pour ne pas relire sans fin les sites sans réponse). Remplies ensuite par l'enrichissement automatique du CRM.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "shopCategory" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "shopCategoryAt" TIMESTAMP(3);
