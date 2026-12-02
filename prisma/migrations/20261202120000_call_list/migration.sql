-- Ma journée › « À appeler » : contacts mis de côté pour un appel, par personne.
CREATE TABLE IF NOT EXISTS "CallListItem" (
    "userId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallListItem_pkey" PRIMARY KEY ("userId","contactId"),
    CONSTRAINT "CallListItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CallListItem_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "CallListItem_contactId_idx" ON "CallListItem"("contactId");
