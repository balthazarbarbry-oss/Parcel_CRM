-- Tâches de Management ajoutées au calendrier : une entrée du calendrier n'a plus forcément d'entreprise.
ALTER TABLE "CalendarEntry" ALTER COLUMN "companyId" DROP NOT NULL;
ALTER TABLE "CalendarEntry" ADD COLUMN "title" TEXT;
ALTER TABLE "CalendarEntry" ADD COLUMN "assignedTaskId" TEXT;
CREATE INDEX "CalendarEntry_assignedTaskId_idx" ON "CalendarEntry"("assignedTaskId");
ALTER TABLE "CalendarEntry" ADD CONSTRAINT "CalendarEntry_assignedTaskId_fkey" FOREIGN KEY ("assignedTaskId") REFERENCES "AssignedTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
