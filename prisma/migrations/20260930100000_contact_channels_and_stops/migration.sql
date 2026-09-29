-- AlterTable
ALTER TABLE "Contact" ADD COLUMN "email2" TEXT;
ALTER TABLE "Contact" ADD COLUMN "phone2" TEXT;
ALTER TABLE "Contact" ADD COLUMN "linkedin" TEXT;
ALTER TABLE "Contact" ADD COLUMN "isDecisionMaker" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Contact" ADD COLUMN "stoppedChannels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
