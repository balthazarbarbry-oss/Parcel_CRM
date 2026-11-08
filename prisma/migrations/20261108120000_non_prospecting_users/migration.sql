-- Comptes qui ne prospectent pas : mêmes droits qu'un administrateur, sans page Prospecter ni file du jour, et sans fiche attribuée.
-- Alexis devient l'un d'eux ; ses fiches et ses tâches de prospection prévues passent à Balthazar.
-- Sans danger à rejouer : une fois fait, plus rien ne correspond.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "prospects" BOOLEAN NOT NULL DEFAULT true;

-- 1. Tâches de prospection prévues d'Alexis (pas ses tâches de Management) : à Balthazar.
UPDATE "CalendarEntry" e SET "ownerId" = b."id"
FROM "User" a, "User" b
WHERE a."name" = 'alexis' AND b."name" = 'balthazar'
  AND e."ownerId" = a."id"
  AND e."status" = 'PLANNED'
  AND e."assignedTaskId" IS NULL
  AND e."type" IN ('CALL', 'EMAIL', 'FOLLOW_UP', 'LINKEDIN', 'WHATSAPP');

-- 2. Ses fiches : à Balthazar.
UPDATE "Company" c SET "assignedToId" = b."id"
FROM "User" a, "User" b
WHERE a."name" = 'alexis' AND b."name" = 'balthazar' AND c."assignedToId" = a."id";

-- 3. Alexis : administrateur qui ne prospecte pas.
UPDATE "User" SET "role" = 'ADMIN', "prospects" = false WHERE "name" = 'alexis';

-- 4. Aucune fiche attribuée à un compte qui ne prospecte pas, quel que soit le chemin (extension LinkedIn, Calendly, actions groupées…).
CREATE OR REPLACE FUNCTION "company_owner_prospects"() RETURNS trigger AS $$
BEGIN
  IF NEW."assignedToId" IS NOT NULL AND EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."assignedToId" AND NOT "prospects") THEN
    NEW."assignedToId" := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "company_owner_prospects" ON "Company";
CREATE TRIGGER "company_owner_prospects" BEFORE INSERT OR UPDATE OF "assignedToId" ON "Company"
FOR EACH ROW EXECUTE FUNCTION "company_owner_prospects"();
