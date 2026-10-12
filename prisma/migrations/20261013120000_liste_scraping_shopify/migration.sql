-- Les fiches de la liste du scraping (importées le 24/09/2026 entre 09h07 et 09h12 UTC, source vide) sont toutes des boutiques Shopify :
-- on leur donne la plateforme Shopify. Les fiches dont une autre plateforme a déjà été détectée sont laissées telles quelles.
UPDATE "Company"
SET "cms" = 'SHOPIFY'
WHERE "cms" IS NULL
  AND "source" IS NULL
  AND "createdAt" >= TIMESTAMP '2026-09-24 09:07:00'
  AND "createdAt" < TIMESTAMP '2026-09-24 09:12:00';
