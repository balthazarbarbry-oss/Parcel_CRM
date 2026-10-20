-- Relations proches : une fiche par personne, hors prospection des entreprises. Idempotent.
CREATE TABLE IF NOT EXISTS "Relation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT,
    "company" TEXT,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "linkedin" TEXT,
    "notes" TEXT,
    "log" JSONB NOT NULL DEFAULT '[]',
    "lastContactAt" TIMESTAMP(3),
    "nextContactAt" TIMESTAMP(3),
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Relation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Relation_ownerId_nextContactAt_idx" ON "Relation"("ownerId", "nextContactAt");
DO $$ BEGIN
    ALTER TABLE "Relation" ADD CONSTRAINT "Relation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
