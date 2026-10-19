-- Schéma de prospection en trois canaux parallèles (Cold call, LinkedIn, Mailing) : J0 de chaque entreprise, étape de chaque modèle. Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "cycleStartedAt" TIMESTAMP(3);
ALTER TABLE "EmailTemplate" ADD COLUMN IF NOT EXISTS "stage" TEXT;

-- Modèles existants rangés d'après leur nom (seulement ceux sans étape) : Mail 1 = premier contact, Mail 2 = relance 1, Mail 3 = relance 2, Mail 4 = relance 3.
UPDATE "EmailTemplate" SET "stage" = 'MAIL_4' WHERE "stage" IS NULL AND "channel" = 'EMAIL' AND "name" ~* 'relance\s*3';
UPDATE "EmailTemplate" SET "stage" = 'MAIL_3' WHERE "stage" IS NULL AND "channel" = 'EMAIL' AND "name" ~* 'relance\s*2';
UPDATE "EmailTemplate" SET "stage" = 'MAIL_2' WHERE "stage" IS NULL AND "channel" = 'EMAIL' AND ("name" ~* '^mail\s*2\M' OR "name" ~* 'relance\s*1');
UPDATE "EmailTemplate" SET "stage" = 'MAIL_1' WHERE "stage" IS NULL AND "channel" = 'EMAIL' AND "name" ~* '^mail\s*1\M';
UPDATE "EmailTemplate" SET "stage" = 'LINKEDIN_1' WHERE "stage" IS NULL AND "channel" = 'LINKEDIN' AND "name" ~* '(message|linkedin)\s*1\M';
UPDATE "EmailTemplate" SET "stage" = 'LINKEDIN_2' WHERE "stage" IS NULL AND "channel" = 'LINKEDIN' AND "name" ~* '(message|linkedin)\s*2\M';
UPDATE "EmailTemplate" SET "stage" = 'LINKEDIN_3' WHERE "stage" IS NULL AND "channel" = 'LINKEDIN' AND "name" ~* '(message|linkedin)\s*3\M';
