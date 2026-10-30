-- Tier 1 = Grandes enseignes, Tier 3 = petits marchands : les deux numéros s'échangent sur les fiches et les vues enregistrées. Une seule fois, même si le script repasse.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Setting" WHERE "key" = 'tiers-swapped') THEN
    UPDATE "Company" SET "tier" = CASE "tier" WHEN 'T1' THEN 'T3' ELSE 'T1' END WHERE "tier" IN ('T1', 'T3');
    UPDATE "SavedView" SET "query" = replace(replace(replace("query", 'tier=T1', 'tier=@'), 'tier=T3', 'tier=T1'), 'tier=@', 'tier=T3') WHERE "query" ~ 'tier=T[13]';
    INSERT INTO "Setting" ("key", "value") VALUES ('tiers-swapped', 'on');
  END IF;
END $$;
