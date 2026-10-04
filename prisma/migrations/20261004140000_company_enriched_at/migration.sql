-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "enrichedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Company_enrichedAt_idx" ON "Company"("enrichedAt");


-- Les fiches déjà en base ne repassent pas par l'enrichissement automatique : il vise les nouvelles fiches.
UPDATE "Company" SET "enrichedAt" = CURRENT_TIMESTAMP;
