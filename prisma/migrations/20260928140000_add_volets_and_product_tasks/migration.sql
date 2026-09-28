-- CreateEnum
CREATE TYPE "Volet" AS ENUM ('SALES', 'TECH', 'ADMIN');

-- CreateEnum
CREATE TYPE "ProductTaskStatus" AS ENUM ('BACKLOG', 'IN_PROGRESS', 'DONE');

-- AlterTable
ALTER TABLE "CalendarEntry" ADD COLUMN     "volet" "Volet" NOT NULL DEFAULT 'SALES';

-- AlterTable
ALTER TABLE "EmailTemplate" ADD COLUMN     "volet" "Volet" NOT NULL DEFAULT 'SALES';

-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "volet" "Volet" NOT NULL DEFAULT 'SALES';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "volet" "Volet";

-- CreateTable
CREATE TABLE "ProductTask" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ProductTaskStatus" NOT NULL DEFAULT 'BACKLOG',
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductTask_status_idx" ON "ProductTask"("status");

-- AddForeignKey
ALTER TABLE "ProductTask" ADD CONSTRAINT "ProductTask_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
