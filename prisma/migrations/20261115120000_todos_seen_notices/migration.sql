-- Liste « À faire » de Ma journée (tâches partagées entre plusieurs personnes) et notifications déjà montrées. Sans danger à rejouer.
CREATE TABLE IF NOT EXISTS "Todo" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "kind" TEXT,
    "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL',
    "day" TEXT NOT NULL,
    "time" TEXT,
    "companyId" TEXT,
    "createdById" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Todo_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "SeenNotice" (
    "userId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SeenNotice_pkey" PRIMARY KEY ("userId","noticeId")
);
CREATE TABLE IF NOT EXISTS "_TodoAssignees" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,
    CONSTRAINT "_TodoAssignees_AB_pkey" PRIMARY KEY ("A","B")
);
CREATE INDEX IF NOT EXISTS "Todo_day_idx" ON "Todo"("day");
CREATE INDEX IF NOT EXISTS "Todo_companyId_idx" ON "Todo"("companyId");
CREATE INDEX IF NOT EXISTS "SeenNotice_at_idx" ON "SeenNotice"("at");
CREATE INDEX IF NOT EXISTS "_TodoAssignees_B_index" ON "_TodoAssignees"("B");
DO $$ BEGIN
    ALTER TABLE "Todo" ADD CONSTRAINT "Todo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "Todo" ADD CONSTRAINT "Todo_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "Todo" ADD CONSTRAINT "Todo_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "SeenNotice" ADD CONSTRAINT "SeenNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "_TodoAssignees" ADD CONSTRAINT "_TodoAssignees_A_fkey" FOREIGN KEY ("A") REFERENCES "Todo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "_TodoAssignees" ADD CONSTRAINT "_TodoAssignees_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
