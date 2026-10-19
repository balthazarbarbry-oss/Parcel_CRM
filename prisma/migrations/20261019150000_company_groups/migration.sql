-- Fiches de groupe : une marque peut appartenir à un groupe (une autre fiche du CRM qui réunit plusieurs entreprises). Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "groupId" TEXT;
CREATE INDEX IF NOT EXISTS "Company_groupId_idx" ON "Company"("groupId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Company_groupId_fkey') THEN
    ALTER TABLE "Company" ADD CONSTRAINT "Company_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
