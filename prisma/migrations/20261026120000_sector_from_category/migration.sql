-- Secteur rempli d'après la catégorie déjà lue sur le site des boutiques sans secteur (jusqu'ici une simple suggestion).
-- Idempotent : seulement les fiches toujours sans secteur (vide ou « Autre »), jamais « Généraliste & divers ».
UPDATE "Company"
SET "sector" = "shopCategory"
WHERE ("sector" IS NULL OR BTRIM("sector") = '' OR "sector" = 'Autre')
  AND "shopCategory" IS NOT NULL
  AND BTRIM("shopCategory") <> ''
  AND "shopCategory" <> 'Généraliste & divers';
