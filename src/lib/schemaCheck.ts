import { prisma } from "@/lib/prisma";

/**
 * Colonnes ajoutées par les dernières migrations. Les migrations SQL se lancent à la main dans Supabase : si l'une a été
 * oubliée, presque toutes les pages plantent avec un identifiant d'erreur peu parlant. Cette liste permet d'afficher
 * exactement ce qu'il manque et le SQL à lancer.
 */
const REQUIRED: { table: string; column: string; sql: string; after?: string[]; nullable?: boolean }[] = [
  { table: "Contact", column: "email2", sql: "TEXT" },
  { table: "Contact", column: "phone2", sql: "TEXT" },
  { table: "Contact", column: "linkedin", sql: "TEXT" },
  { table: "Contact", column: "isDecisionMaker", sql: "BOOLEAN NOT NULL DEFAULT false" },
  { table: "Contact", column: "stoppedChannels", sql: "TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]" },
  { table: "Company", column: "cmsCheckedAt", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "trafficRank", sql: "INTEGER" },
  { table: "Company", column: "shopCategory", sql: "TEXT" },
  { table: "Company", column: "shopCategoryAt", sql: "TIMESTAMP(3)" },
  { table: "GoogleAccount", column: "scope", sql: "TEXT" },
  { table: "GoogleAccount", column: "mailSyncedAt", sql: "TIMESTAMP(3)" },
  { table: "GoogleAccount", column: "mailSyncStartedAt", sql: "TIMESTAMP(3)" },
  {
    table: "Interaction",
    column: "externalId",
    sql: "TEXT",
    after: ['CREATE UNIQUE INDEX IF NOT EXISTS "Interaction_externalId_key" ON "Interaction"("externalId");'],
  },
  // Tâches de Management ajoutées au calendrier : une entrée du calendrier n'a plus forcément d'entreprise.
  { table: "CalendarEntry", column: "companyId", sql: "", nullable: true },
  { table: "CalendarEntry", column: "title", sql: "TEXT" },
  { table: "CalendarEntry", column: "skippedAt", sql: "TIMESTAMP(3)" },
  { table: "CalendarEntry", column: "cycleStage", sql: "TEXT" },
  { table: "Company", column: "snoozedUntil", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "monthlyPrice", sql: "DOUBLE PRECISION" },
  { table: "Company", column: "billingStart", sql: "TEXT" },
  { table: "Company", column: "tier", sql: "TEXT" },
  { table: "Company", column: "tierAt", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "tierLocked", sql: "BOOLEAN NOT NULL DEFAULT false" },
  { table: "Company", column: "deciderCheckedAt", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "demoUrl", sql: "TEXT" },
  { table: "Company", column: "pitch", sql: "JSONB" },
  { table: "Company", column: "pitchAt", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "autoStep", sql: "INTEGER NOT NULL DEFAULT 0" },
  { table: "Company", column: "autoStartedAt", sql: "TIMESTAMP(3)" },
  { table: "Company", column: "autoNextAt", sql: "TIMESTAMP(3)" },
  { table: "CalendarEntry", column: "outcome", sql: "TEXT" },
  { table: "CalendarEntry", column: "session", sql: "TEXT" },
  { table: "Company", column: "groupId", sql: "TEXT" },
  { table: "Company", column: "cycleStartedAt", sql: "TIMESTAMP(3)" },
  { table: "EmailTemplate", column: "stage", sql: "TEXT" },
  { table: "CalendarEntry", column: "reason", sql: "TEXT" },
  { table: "EmailTemplate", column: "roles", sql: "TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]" },
  { table: "EmailTemplate", column: "cms", sql: `"CompanyCms"[] NOT NULL DEFAULT ARRAY[]::"CompanyCms"[]` },
  {
    table: "CalendarEntry",
    column: "assignedTaskId",
    sql: "TEXT",
    after: [
      'CREATE INDEX IF NOT EXISTS "CalendarEntry_assignedTaskId_idx" ON "CalendarEntry"("assignedTaskId");',
      `DO $$ BEGIN ALTER TABLE "CalendarEntry" ADD CONSTRAINT "CalendarEntry_assignedTaskId_fkey" FOREIGN KEY ("assignedTaskId") REFERENCES "AssignedTask"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    ],
  },
];

export type SchemaReport = { ok: boolean; missing: string[]; sql: string };

export async function checkSchema(): Promise<SchemaReport> {
  const tables = [...new Set(REQUIRED.map((r) => r.table))];
  const rows = await prisma.$queryRawUnsafe<{ table_name: string; column_name: string; is_nullable: string }[]>(
    `SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ANY($1::text[])`,
    tables
  );
  const found = new Map(rows.map((r) => [`${r.table_name}.${r.column_name}`, r.is_nullable === "YES"]));
  const missing = REQUIRED.filter((r) => {
    const nullable = found.get(`${r.table}.${r.column}`);
    return r.nullable ? nullable === false : nullable === undefined;
  });
  const sql = missing
    .flatMap((m) => [
      m.nullable ? `ALTER TABLE "${m.table}" ALTER COLUMN "${m.column}" DROP NOT NULL;` : `ALTER TABLE "${m.table}" ADD COLUMN IF NOT EXISTS "${m.column}" ${m.sql};`,
      ...(m.after ?? []),
    ])
    .join("\n");
  return { ok: missing.length === 0, missing: missing.map((m) => `${m.table}.${m.column}${m.nullable ? " (doit accepter le vide)" : ""}`), sql };
}
