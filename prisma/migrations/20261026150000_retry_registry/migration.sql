-- Fiches « Pappers : rien trouvé » (aucun SIREN) : relues avec la nouvelle lecture des mentions légales et des CGV
-- (SIREN avec tirets, numéro de TVA, pages PrestaShop et Shopify par défaut), puis Pappers par SIREN.
-- Idempotent : remettre « mentions légales pas encore lues » sur des fiches toujours sans SIREN.
UPDATE "Company" SET "legalFound" = NULL WHERE "registryCheckedAt" IS NOT NULL AND COALESCE(BTRIM("siren"), '') = '';
