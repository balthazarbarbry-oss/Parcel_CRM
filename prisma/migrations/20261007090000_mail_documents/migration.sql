-- AlterTable
ALTER TABLE "MailAsset" ADD COLUMN     "autoAttach" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "storagePath" TEXT,
ALTER COLUMN "data" DROP NOT NULL;


-- Ancien réglage « joindre automatiquement » (un seul PDF) : repris sur le document lui-même.
UPDATE "MailAsset" SET "autoAttach" = true
WHERE "id" IN (
  SELECT ("value"::json ->> 'assetId') FROM "Setting"
  WHERE "key" LIKE 'mailAttachment:%' AND ("value"::json ->> 'auto') = 'true'
);
DELETE FROM "Setting" WHERE "key" LIKE 'mailAttachment:%';
