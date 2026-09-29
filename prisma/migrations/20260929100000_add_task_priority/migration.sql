-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('NORMAL', 'IMPORTANT', 'URGENT');

-- AlterTable
ALTER TABLE "ProductTask" ADD COLUMN     "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "AdminTask" ADD COLUMN     "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL';
