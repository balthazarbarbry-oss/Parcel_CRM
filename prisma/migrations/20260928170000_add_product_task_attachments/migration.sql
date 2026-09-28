-- CreateTable
CREATE TABLE "ProductTaskAttachment" (
    "id" TEXT NOT NULL,
    "productTaskId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contentType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductTaskAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductTaskAttachment_productTaskId_idx" ON "ProductTaskAttachment"("productTaskId");

-- AddForeignKey
ALTER TABLE "ProductTaskAttachment" ADD CONSTRAINT "ProductTaskAttachment_productTaskId_fkey" FOREIGN KEY ("productTaskId") REFERENCES "ProductTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
