-- AlterTable
ALTER TABLE "ProductObjective" ADD COLUMN "volet" "Volet" NOT NULL DEFAULT 'TECH';
ALTER TABLE "ProductObjective" ADD COLUMN "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "ProductObjective" ADD COLUMN "dueDate" TIMESTAMP(3);
ALTER TABLE "ProductObjective" ADD COLUMN "done" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CrmSuggestion" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "authorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmSuggestion_pkey" PRIMARY KEY ("id")
);
