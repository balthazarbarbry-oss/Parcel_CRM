-- Sortie du Tri (liste « Nouvelles », départ du cycle) et réponse aux invitations d'agenda. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "readyAt" TIMESTAMP(3);
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "answer" TEXT;

-- « Terminé » déjà cliqué : la date de sortie du Tri est celle notée par le bouton.
UPDATE "Company" c SET "readyAt" = ((s."value"::json->>'at')::timestamptz AT TIME ZONE 'UTC')
FROM "Setting" s
WHERE s."key" = 'contacts-ok:' || c."id" AND s."value" LIKE '{%"at"%' AND c."readyAt" IS NULL;

-- Les boutiques PrestaShop renvoyaient une page vide au CRM (en-tête Accept) : mentions légales, SIREN et secteur relus.
UPDATE "Company" SET "shopCategoryAt" = NULL
WHERE (COALESCE(BTRIM("sector"), '') = '' OR "sector" = 'Autre') AND ("relevance" IS NULL OR "relevance" <> 'LOW');
UPDATE "Company" SET "legalFound" = NULL WHERE COALESCE(BTRIM("siren"), '') = '' AND "legalFound" IS NOT NULL;
UPDATE "Company" SET "enrichedAt" = NULL
WHERE COALESCE(BTRIM("siren"), '') = '' AND "website" IS NOT NULL AND "enrichedAt" IS NOT NULL
  AND (COALESCE(BTRIM("sector"), '') = '' OR "sector" = 'Autre') AND ("relevance" IS NULL OR "relevance" <> 'LOW');
