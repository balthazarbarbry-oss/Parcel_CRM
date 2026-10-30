-- Les niveaux A/B/C sont remplacés par les Tiers : tout est recalculé d'après le CA, à la première ouverture des Listes.
UPDATE "Company" SET "tier" = NULL, "tierAt" = NULL, "tierLocked" = false WHERE "tier" IN ('A', 'B', 'C');
