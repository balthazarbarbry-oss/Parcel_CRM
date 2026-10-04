-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "_ProductTaskAssignees" ADD CONSTRAINT "_ProductTaskAssignees_AB_pkey" PRIMARY KEY ("A", "B");

-- DropIndex
DROP INDEX "_ProductTaskAssignees_AB_unique";

-- CreateTable
CREATE TABLE "DeletedCompany" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "deletedById" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedCompany_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeletedCompany_deletedAt_idx" ON "DeletedCompany"("deletedAt");

-- CreateIndex
CREATE INDEX "DeletedCompany_companyId_idx" ON "DeletedCompany"("companyId");

