-- AlterTable
ALTER TABLE "Leave" ADD COLUMN     "fromTime" TEXT,
ADD COLUMN     "toTime" TEXT,
ADD COLUMN     "weekly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "_EntryParticipants" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_EntryParticipants_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_EntryParticipants_B_index" ON "_EntryParticipants"("B");

-- AddForeignKey
ALTER TABLE "_EntryParticipants" ADD CONSTRAINT "_EntryParticipants_A_fkey" FOREIGN KEY ("A") REFERENCES "CalendarEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_EntryParticipants" ADD CONSTRAINT "_EntryParticipants_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
