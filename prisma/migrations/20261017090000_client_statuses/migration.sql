-- Statuts clients refaits : Call de démo planifié → En attente de test → En test → Pilote 1 → Pilote 2 → Déployé (+ En attente et Perdu, gardés).
-- « Call de négo » devient « Pilote 1 », « Signé » devient « Déployé » (l'ancien « Déploiement », même valeur DEPLOYMENT).
-- Idempotent : le type n'est refait que s'il contient encore les anciennes valeurs ; les remplacements de texte ne trouvent plus rien ensuite.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'PipelineStatus' AND e.enumlabel IN ('WON', 'NEGOTIATION_CALL')
  ) THEN
    ALTER TYPE "PipelineStatus" RENAME TO "PipelineStatus_old";
    CREATE TYPE "PipelineStatus" AS ENUM ('TO_CONTACT', 'TO_CALL', 'DEMO_SCHEDULED', 'AWAITING_TEST', 'TESTING', 'PILOT_1', 'PILOT_2', 'DEPLOYMENT', 'ON_HOLD', 'LOST');
    ALTER TABLE "Company" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "Company" ALTER COLUMN "status" TYPE "PipelineStatus"
      USING (CASE "status"::text WHEN 'WON' THEN 'DEPLOYMENT' WHEN 'NEGOTIATION_CALL' THEN 'PILOT_1' ELSE "status"::text END)::"PipelineStatus";
    ALTER TABLE "Company" ALTER COLUMN "status" SET DEFAULT 'TO_CONTACT';
    ALTER TABLE "StatusChange" ALTER COLUMN "status" TYPE "PipelineStatus"
      USING (CASE "status"::text WHEN 'WON' THEN 'DEPLOYMENT' WHEN 'NEGOTIATION_CALL' THEN 'PILOT_1' ELSE "status"::text END)::"PipelineStatus";
    DROP TYPE "PipelineStatus_old";
  END IF;
END $$;

-- Règles d'automatisation, objectifs, vues enregistrées et fiches de la corbeille qui citent les anciens statuts.
UPDATE "Rule" SET "value" = 'DEPLOYMENT' WHERE "value" = 'WON';
UPDATE "Rule" SET "value" = 'PILOT_1' WHERE "value" = 'NEGOTIATION_CALL';
UPDATE "Rule" SET "params" = replace(replace("params"::text, '"WON"', '"DEPLOYMENT"'), '"NEGOTIATION_CALL"', '"PILOT_1"')::jsonb
  WHERE "params"::text LIKE '%"WON"%' OR "params"::text LIKE '%"NEGOTIATION_CALL"%';
UPDATE "Goal" SET "metric" = 'STATUS:DEPLOYMENT' WHERE "metric" = 'STATUS:WON';
UPDATE "Goal" SET "metric" = 'STATUS:PILOT_1' WHERE "metric" = 'STATUS:NEGOTIATION_CALL';
UPDATE "SavedView" SET "query" = regexp_replace(regexp_replace("query", '(^|[=,])WON($|[,&])', '\1DEPLOYMENT\2', 'g'), 'NEGOTIATION_CALL', 'PILOT_1', 'g')
  WHERE "query" ~ '(^|[=,])WON($|[,&])' OR "query" LIKE '%NEGOTIATION_CALL%';
UPDATE "DeletedCompany" SET "snapshot" = regexp_replace(regexp_replace("snapshot"::text, '"status": ?"WON"', '"status": "DEPLOYMENT"', 'g'), '"status": ?"NEGOTIATION_CALL"', '"status": "PILOT_1"', 'g')::jsonb
  WHERE "snapshot"::text ~ '"status": ?"(WON|NEGOTIATION_CALL)"';
