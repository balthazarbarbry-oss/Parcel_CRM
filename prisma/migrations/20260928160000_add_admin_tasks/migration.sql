-- CreateEnum
CREATE TYPE "AdminTaskCategory" AS ENUM ('CRM', 'DOCS');

-- CreateEnum
CREATE TYPE "AdminTaskStatus" AS ENUM ('BACKLOG', 'IN_PROGRESS', 'DONE');

-- CreateTable
CREATE TABLE "AdminTask" (
    "id" TEXT NOT NULL,
    "category" "AdminTaskCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "link" TEXT,
    "status" "AdminTaskStatus" NOT NULL DEFAULT 'BACKLOG',
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminTask_category_status_idx" ON "AdminTask"("category", "status");

-- AddForeignKey
ALTER TABLE "AdminTask" ADD CONSTRAINT "AdminTask_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
