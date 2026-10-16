-- « Passer » dans le cockpit de prospection : la tâche passée est mémorisée et reste derrière les autres de sa catégorie quelques jours.
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "skippedAt" TIMESTAMP(3);
