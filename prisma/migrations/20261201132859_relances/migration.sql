-- CreateTable
CREATE TABLE "Relance" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Relance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_RelanceContacts" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_RelanceContacts_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "Relance_createdById_doneAt_idx" ON "Relance"("createdById", "doneAt");

-- CreateIndex
CREATE INDEX "_RelanceContacts_B_index" ON "_RelanceContacts"("B");

-- AddForeignKey
ALTER TABLE "Relance" ADD CONSTRAINT "Relance_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Relance" ADD CONSTRAINT "Relance_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_RelanceContacts" ADD CONSTRAINT "_RelanceContacts_A_fkey" FOREIGN KEY ("A") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_RelanceContacts" ADD CONSTRAINT "_RelanceContacts_B_fkey" FOREIGN KEY ("B") REFERENCES "Relance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
