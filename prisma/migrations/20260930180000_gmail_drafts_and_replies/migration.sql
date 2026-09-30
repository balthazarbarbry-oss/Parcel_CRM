-- Gmail : brouillons pré-remplis, détection des réponses / mails envoyés / mails rejetés.
ALTER TABLE "GoogleAccount" ADD COLUMN "scope" TEXT;
ALTER TABLE "GoogleAccount" ADD COLUMN "mailSyncedAt" TIMESTAMP(3);
ALTER TABLE "GoogleAccount" ADD COLUMN "mailSyncStartedAt" TIMESTAMP(3);

ALTER TABLE "Interaction" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "Interaction_externalId_key" ON "Interaction"("externalId");
