-- Cycle de vente (Cold call → Mail 1 → Cold call 2 → Mail 2 → Mail 3 → Meeting) : l'étape du cycle d'une tâche de prospection,
-- et la pause d'une entreprise « pas intéressée » (cachée 3 semaines, puis de retour en Cold call).
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "cycleStage" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "snoozedUntil" TIMESTAMP(3);
