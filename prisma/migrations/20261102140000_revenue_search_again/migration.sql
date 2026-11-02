-- Recherche approfondie du CA renforcée (plus de pages du site lues, plan du site, formats du SIREN) : toutes les fiches sans CA sont cherchées à nouveau.
UPDATE "Company" SET "revenueCheckedAt" = NULL WHERE "revenueCheckedAt" IS NOT NULL;
