// Sauvegarde logique de toute la base (une liste de lignes par table) et restauration dans une base vide créée par les migrations.
// Utilisé par la sauvegarde quotidienne (/api/cron/backup) et à la main :
//   node scripts/db-backup.mjs dump fichier.json.gz            (base de DATABASE_URL)
//   node scripts/db-backup.mjs restore fichier.json.gz         (base vide ; refuse une base qui n'est pas locale sans --production)
//   node scripts/db-backup.mjs empty                           (vide toutes les tables du CRM, schéma gardé ; même garde-fou)
//   node scripts/db-backup.mjs info fichier.json.gz            (date et nombre de lignes des principales tables d'une sauvegarde)
import { gunzipSync, gzipSync } from "node:zlib";

// Ordre d'insertion qui respecte les clés étrangères ; une table absente de la liste passe à la fin.
const ORDER = ["User", "Company", "Contact", "AssignedTask", "CalendarEntry", "Interaction", "StatusChange", "EmailTemplate", "Goal", "ProductObjective",
  "CrmSuggestion", "ProductTask", "_ProductTaskAssignees", "ProductTaskChecklistItem", "ProductTaskAttachment", "AdminTask", "SavedView", "GoogleAccount", "Setting"];
// Références d'une table vers elle-même : posées après coup.
const SELF = { CalendarEntry: "parentId" };

/** `skip` : tables laissées de côté (sauvegarde allégée). */
export async function dumpDatabase(prisma, skip = /** @type {string[]} */ ([])) {
  const tables = (await prisma.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`
  )).map((r) => r.table_name).filter((t) => !skip.includes(t));
  const data = { version: 1, at: new Date().toISOString(), tables: {} };
  for (const t of tables) data.tables[t] = await prisma.$queryRawUnsafe(`SELECT * FROM "${t}"`);
  return gzipSync(Buffer.from(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v))));
}

/**
 * Restaure une sauvegarde dans une base neuve, tout ou rien (une seule transaction). Une base déjà utilisée (comptes ou fiches) est refusée.
 * Une base neuve n'est pas tout à fait vide : les migrations y posent les modèles de mails par défaut ; ils sont remplacés par ceux de
 * la sauvegarde.
 */
export async function restoreDatabase(prisma, gz) {
  const data = JSON.parse(gunzipSync(gz).toString("utf8"));
  const names = Object.keys(data.tables);
  const order = [...ORDER.filter((t) => names.includes(t)), ...names.filter((t) => !ORDER.includes(t))];
  const counts = {};
  await prisma.$transaction(
    async (tx) => {
      const [{ n }] = await tx.$queryRawUnsafe(`SELECT (SELECT count(*) FROM "User") + (SELECT count(*) FROM "Company") AS n`);
      if (Number(n) > 0) throw new Error("Cette base contient déjà des données : restauration refusée (elle doit être vide).");
      for (const t of [...order].reverse()) await tx.$executeRawUnsafe(`DELETE FROM "${t}"`);
      for (const t of order) {
        const rows = data.tables[t];
        counts[t] = rows.length;
        if (!rows.length) continue;
        const self = SELF[t];
        const json = JSON.stringify(self ? rows.map((r) => ({ ...r, [self]: null })) : rows);
        await tx.$executeRawUnsafe(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(NULL::"${t}", $1::json)`, json);
        if (self) {
          await tx.$executeRawUnsafe(
            `UPDATE "${t}" t SET "${self}" = x."${self}" FROM json_populate_recordset(NULL::"${t}", $1::json) x WHERE t.id = x.id AND x."${self}" IS NOT NULL`,
            JSON.stringify(rows)
          );
        }
      }
    },
    { maxWait: 60_000, timeout: 30 * 60_000 }
  );
  return counts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, file] = process.argv.slice(2);
  const { readFileSync, writeFileSync } = await import("node:fs");
  const m = await import("../src/generated/prisma/index.js");
  const prisma = new (m.default ?? m).PrismaClient();
  try {
    if (cmd === "dump" && file) {
      writeFileSync(file, await dumpDatabase(prisma));
      console.log(`Sauvegarde écrite : ${file}`);
    } else if (cmd === "restore" && file) {
      const url = process.env.DATABASE_URL ?? "";
      if (!/localhost|127\.0\.0\.1/.test(url) && !process.argv.includes("--production")) throw new Error("Base distante : ajoute --production si tu es sûr (la base doit être vide).");
      console.log(await restoreDatabase(prisma, readFileSync(file)));
    } else if (cmd === "info" && file) {
      const data = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
      const n = (t) => data.tables[t]?.length ?? 0;
      if (!n("User")) throw new Error("Sauvegarde sans comptes : incomplète ?");
      const files = (data.tables.ProductTaskAttachment ?? []).filter((a) => a.path).length;
      const mb = (readFileSync(file).length / 1048576).toFixed(1);
      console.log(`Sauvegarde du ${new Date(data.at).toLocaleString("fr-FR")} (${mb} Mo) : ${n("User")} comptes, ${n("Company")} entreprises, ${n("Contact")} contacts, ${n("CalendarEntry")} tâches, ${n("Interaction")} échanges, ${files} pièce(s) jointe(s) stockée(s), ${Object.keys(data.tables).length} tables`);
    } else if (cmd === "empty") {
      // Base qui recevra une copie (ex. ancien projet) : ses tables du CRM sont vidées, le schéma et l'historique des migrations restent.
      const url = process.env.DATABASE_URL ?? "";
      if (!/localhost|127\.0\.0\.1/.test(url) && !process.argv.includes("--production")) throw new Error("Base distante : ajoute --production si tu es sûr (toutes ses données seront effacées).");
      const tables = await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
      if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(", ")} CASCADE`);
      console.log(`${tables.length} table(s) vidée(s)`);
    } else {
      console.log("Usage : node scripts/db-backup.mjs dump|restore|info fichier.json.gz | empty");
    }
  } finally {
    await prisma.$disconnect();
  }
}
