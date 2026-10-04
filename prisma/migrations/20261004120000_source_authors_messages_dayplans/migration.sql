-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('MANUAL', 'IMPORT', 'LINKEDIN', 'WEBSITE', 'REFERRAL', 'EVENT', 'OTHER');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "source" "LeadSource";

-- AlterTable
ALTER TABLE "Interaction" ADD COLUMN     "authorId" TEXT,
ADD COLUMN     "calendarEntryId" TEXT;

-- AlterTable
ALTER TABLE "StatusChange" ADD COLUMN     "userId" TEXT;

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conv" TEXT NOT NULL,
    "fromId" TEXT,
    "text" TEXT NOT NULL,
    "ref" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageRead" (
    "userId" TEXT NOT NULL,
    "conv" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageRead_pkey" PRIMARY KEY ("userId","conv")
);

-- CreateTable
CREATE TABLE "DayPlan" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DayPlan_pkey" PRIMARY KEY ("userId","day")
);

-- CreateIndex
CREATE INDEX "Message_conv_createdAt_idx" ON "Message"("conv", "createdAt");

-- CreateIndex
CREATE INDEX "Company_source_idx" ON "Company"("source");

-- CreateIndex
CREATE INDEX "Interaction_authorId_idx" ON "Interaction"("authorId");

-- CreateIndex
CREATE INDEX "Interaction_calendarEntryId_idx" ON "Interaction"("calendarEntryId");

-- CreateIndex
CREATE INDEX "StatusChange_userId_idx" ON "StatusChange"("userId");

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_calendarEntryId_fkey" FOREIGN KEY ("calendarEntryId") REFERENCES "CalendarEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusChange" ADD CONSTRAINT "StatusChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageRead" ADD CONSTRAINT "MessageRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayPlan" ADD CONSTRAINT "DayPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Reprise des données : messages, lectures et journées préparées quittent la table Setting pour leurs propres tables.
INSERT INTO "Message" ("id", "conv", "fromId", "text", "ref", "createdAt")
SELECT 'm' || s.m[2] || s.m[3], s.m[1],
       CASE WHEN EXISTS (SELECT 1 FROM "User" u WHERE u."id" = s.v->>'from') THEN s.v->>'from' END,
       COALESCE(s.v->>'text', ''), s.v->'ref', to_timestamp(s.m[2]::bigint / 1000.0) AT TIME ZONE 'UTC'
FROM (SELECT regexp_match("key", '^msg:(.+):(\d{13}):([0-9a-f]+)$') AS m, "value"::jsonb AS v FROM "Setting" WHERE "key" LIKE 'msg:%') s
WHERE s.m IS NOT NULL;

INSERT INTO "MessageRead" ("userId", "conv", "readAt")
SELECT s.m[1], s.m[2], to_timestamp(s."value"::bigint / 1000.0) AT TIME ZONE 'UTC'
FROM (SELECT regexp_match("key", '^msgRead:([^:]+):(.+)$') AS m, "value" FROM "Setting" WHERE "key" LIKE 'msgRead:%' AND "value" ~ '^\d{1,13}$') s
WHERE s.m IS NOT NULL AND EXISTS (SELECT 1 FROM "User" u WHERE u."id" = s.m[1]);

INSERT INTO "DayPlan" ("userId", "day", "data")
SELECT s.m[1], s.m[2], s."value"::jsonb
FROM (SELECT regexp_match("key", '^dayPlan:([^:]+):(\d{4}-\d{2}-\d{2})$') AS m, "value" FROM "Setting" WHERE "key" LIKE 'dayPlan:%') s
WHERE s.m IS NOT NULL AND EXISTS (SELECT 1 FROM "User" u WHERE u."id" = s.m[1]);

DELETE FROM "Setting" WHERE "key" LIKE 'msg:%' OR "key" LIKE 'msgRead:%' OR "key" LIKE 'dayPlan:%';

-- Auteur des notes déjà écrites, retrouvé d'après le nom affiché (les mails reçus, écrits par le prospect, n'en ont pas).
UPDATE "Interaction" i SET "authorId" = u."id" FROM "User" u WHERE i."authorName" = u."displayName" AND i."externalId" IS NULL AND i."authorId" IS NULL;
