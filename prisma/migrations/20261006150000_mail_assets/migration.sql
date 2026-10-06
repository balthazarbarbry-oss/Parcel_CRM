-- CreateTable
CREATE TABLE "MailAsset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MailAsset_userId_kind_idx" ON "MailAsset"("userId", "kind");

-- AddForeignKey
ALTER TABLE "MailAsset" ADD CONSTRAINT "MailAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

