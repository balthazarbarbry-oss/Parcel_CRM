-- Les fiches de l'import de la liste de boutiques (fichier CSV d'adresses de sites, importé le 6 et 7/10/2026 avant la réparation de l'import à 10h07 UTC, source « Import »)
-- sont des boutiques PrestaShop : on leur donne cette plateforme. Les fiches dont une plateforme a déjà été détectée ou choisie sont laissées telles quelles.
UPDATE "Company"
SET "cms" = 'PRESTASHOP'
WHERE "cms" IS NULL
  AND "source" = 'IMPORT'
  AND "createdAt" >= TIMESTAMP '2026-10-06 14:40:00'
  AND "createdAt" < TIMESTAMP '2026-10-07 10:07:00';
