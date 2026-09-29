-- CreateEnum
CREATE TYPE "ProductTaskCategory" AS ENUM ('SITE', 'PARCEL');

-- CreateEnum
CREATE TYPE "CompanyRelevance" AS ENUM ('EXTREMELY', 'VERY', 'MEDIUM', 'LOW');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN "relevance" "CompanyRelevance";

-- AlterTable
ALTER TABLE "ProductTask" ADD COLUMN "category" "ProductTaskCategory";
ALTER TABLE "ProductTask" ADD COLUMN "dueDate" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ProductTaskChecklistItem" (
    "id" TEXT NOT NULL,
    "productTaskId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductTaskChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductTaskChecklistItem_productTaskId_idx" ON "ProductTaskChecklistItem"("productTaskId");

-- AddForeignKey
ALTER TABLE "ProductTaskChecklistItem" ADD CONSTRAINT "ProductTaskChecklistItem_productTaskId_fkey" FOREIGN KEY ("productTaskId") REFERENCES "ProductTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable (attachments: url/path become optional, add inline content for pasted text/code/links)
ALTER TABLE "ProductTaskAttachment" ALTER COLUMN "url" DROP NOT NULL;
ALTER TABLE "ProductTaskAttachment" ALTER COLUMN "path" DROP NOT NULL;
ALTER TABLE "ProductTaskAttachment" ADD COLUMN "content" TEXT;

-- CreateTable (implicit m2m: ProductTask <-> User, relation "ProductTaskAssignees")
CREATE TABLE "_ProductTaskAssignees" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "_ProductTaskAssignees_AB_unique" ON "_ProductTaskAssignees"("A", "B");
CREATE INDEX "_ProductTaskAssignees_B_index" ON "_ProductTaskAssignees"("B");

-- AddForeignKey
ALTER TABLE "_ProductTaskAssignees" ADD CONSTRAINT "_ProductTaskAssignees_A_fkey" FOREIGN KEY ("A") REFERENCES "ProductTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_ProductTaskAssignees" ADD CONSTRAINT "_ProductTaskAssignees_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Migrate existing single owner -> assignees join table
INSERT INTO "_ProductTaskAssignees" ("A", "B") SELECT "id", "ownerId" FROM "ProductTask" WHERE "ownerId" IS NOT NULL;

-- Drop the old single-owner column
ALTER TABLE "ProductTask" DROP CONSTRAINT IF EXISTS "ProductTask_ownerId_fkey";
ALTER TABLE "ProductTask" DROP COLUMN "ownerId";
