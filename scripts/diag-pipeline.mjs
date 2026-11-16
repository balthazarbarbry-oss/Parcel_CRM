// Diagnostic EN LECTURE SEULE : fiches qui ont assez de contacts (2 emails et 1 mobile, la règle de Tri) et pourquoi elles sont, ou non,
// dans la prospection du jour. Rien n'est écrit.
// Base de test : node scripts/diag-pipeline.mjs
// Production : sh scripts/with-prod-db.sh node scripts/diag-pipeline.mjs
// Avec un nombre de jours (node scripts/diag-pipeline.mjs 10) : où sont les fiches dont un contact avec email a été ajouté ou modifié depuis
// 10 jours, y compris celles encore dans le Tri, perdues ou archivées.
// Avec « emails » (node scripts/diag-pipeline.mjs emails) : tous les prospects qui ont un email utilisable (le chiffre « À contacter »), et
// pourquoi chacun est, ou non, dans la prospection.
import { PrismaClient } from "../src/generated/prisma/index.js";

const prisma = new PrismaClient();
const NOT_LEGAL = `COALESCE(k."role", '') <> 'Mentions légales'`;
const EMAILS = `(SELECT COUNT(DISTINCT LOWER(BTRIM(v.e))) FROM "Contact" k, LATERAL (VALUES (k."email"), (k."email2")) v(e) WHERE k."companyId" = c."id" AND ${NOT_LEGAL} AND COALESCE(BTRIM(v.e), '') <> '')`;
const MOBILES = `(SELECT COUNT(*) FROM "Contact" k, LATERAL (VALUES (k."phone"), (k."phone2")) v(p) WHERE k."companyId" = c."id" AND ${NOT_LEGAL} AND regexp_replace(COALESCE(v.p, ''), '[^0-9+]', '', 'g') ~ '^(\\+33|0033|33|0)[67][0-9]{7,}')`;
const PROSPECTING = `('CALL', 'EMAIL', 'FOLLOW_UP', 'LINKEDIN', 'WHATSAPP')`;
const byEmail = process.argv[2] === "emails";
const days = Math.max(0, Math.floor(Number(process.argv[2]) || 0));
const reachable = (channel, a, b) =>
  `EXISTS (SELECT 1 FROM "Contact" k WHERE k."companyId" = c."id" AND NOT ('${channel}' = ANY(k."stoppedChannels")) AND (COALESCE(BTRIM(k."${a}"), '') <> '' OR COALESCE(BTRIM(k."${b}"), '') <> ''))`;
const HAS_EMAIL = reachable("EMAIL", "email", "email2");
const HAS_PHONE = reachable("CALL", "phone", "phone2");
const since = new Date(Date.now() - days * 86_400_000);
const RECENT = `(SELECT COUNT(*) FROM "Contact" k WHERE k."companyId" = c."id" AND k."updatedAt" >= $1 AND (COALESCE(BTRIM(k."email"), '') <> '' OR COALESCE(BTRIM(k."email2"), '') <> ''))`;

const rows = await prisma.$queryRawUnsafe(`
  SELECT c."id", c."name", c."status"::text AS status, c."relevance"::text AS relevance, c."tier", COALESCE(c."revenue", 0) > 0 AS "hasRevenue",
         c."snoozedUntil", c."readyAt", u."displayName" AS owner, ${EMAILS}::int AS emails, ${MOBILES}::int AS mobiles, ${RECENT}::int AS recent,
         EXISTS (SELECT 1 FROM "Setting" s WHERE s."key" = 'contacts-ok:' || c."id") AS pushed, ${HAS_PHONE} AS "hasPhone",
         (SELECT MIN(e."date") FROM "CalendarEntry" e WHERE e."companyId" = c."id" AND e."status" = 'PLANNED' AND e."type" IN ${PROSPECTING}) AS "nextTask",
         EXISTS (SELECT 1 FROM "CalendarEntry" e WHERE e."companyId" = c."id" AND e."status" = 'DONE' AND e."type" IN ${PROSPECTING})
           OR EXISTS (SELECT 1 FROM "Interaction" i WHERE i."companyId" = c."id" AND (i."type" IN ('CALL', 'EMAIL', 'MEETING') OR i."subject" IN ('LinkedIn', 'WhatsApp'))) AS contacted
  FROM "Company" c LEFT JOIN "User" u ON u."id" = c."assignedToId"
  WHERE ${byEmail ? `$1::timestamp IS NOT NULL AND c."status" IN ('TO_CONTACT', 'TO_CALL', 'ON_HOLD') AND COALESCE(c."relevance"::text, '') <> 'LOW' AND ${HAS_EMAIL}` : days ? `${RECENT} > 0` : `$1::timestamp IS NOT NULL AND ${EMAILS} >= 2 AND ${MOBILES} >= 1 AND c."status" <> 'LOST' AND COALESCE(c."relevance"::text, '') <> 'LOW'`}
  ORDER BY c."name"`, since);

const endOfToday = new Date();
endOfToday.setHours(23, 59, 59, 999);
const reason = (c) => {
  if (c.status === "LOST") return "Perdue : hors prospection";
  if (c.relevance === "LOW") return "Pertinence « Peu » : archivée, hors pipeline";
  if (c.nextTask && c.nextTask <= endOfToday) return "OK : tâche de prospection aujourd'hui ou en retard";
  if (c.snoozedUntil && c.snoozedUntil > new Date()) return "En pause (fin de schéma, « En cours »…) : reprend à sa date";
  if (c.nextTask) return "Dans la pipeline, prochaine tâche plus tard (étape suivante, ou reportée par la capacité du jour)";
  if (!c.relevance) return "Non classée (pas de pertinence) : à classer dans Tri › Shopify / PrestaShop / Autres";
  if (!["TO_CONTACT", "TO_CALL"].includes(c.status)) return `Statut ${c.status} (client ou en attente) : hors prospection`;
  if (c.contacted) return "Déjà contactée, schéma arrêté, plus rien de prévu : rien ne la relance";
  // Jamais contactée : mêmes règles que la file du matin (queueWhere, companyFilters.ts).
  if (!c.tier && !c.hasRevenue)
    return c.emails >= 2 && c.mobiles >= 1
      ? "Jamais contactée, sans Tier mais 2 emails et 1 mobile : démarre à l'ouverture de « À prospecter »"
      : "Jamais contactée, sans Tier (CA non indiqué) : hors file tant que le CA n'est pas renseigné";
  if (c.hasPhone) return "Jamais contactée, a un numéro : commence par un Cold call, entre dans la file d'appels au rythme de la capacité du jour";
  if (!c.owner) return "Jamais contactée, sans numéro, attribuée à personne : n'entre pas dans la file de mails";
  return "Jamais contactée, sans numéro : entre dans la file de mails au rythme de la capacité du jour";
};
/** Encore dans Tri › À contacter : classée, jamais contactée, contacts incomplets, pas « Terminé ». */
const inTri = (c) => !!c.relevance && c.relevance !== "LOW" && ["TO_CONTACT", "TO_CALL"].includes(c.status) && !c.contacted && !c.nextTask && (c.emails < 2 || c.mobiles < 1) && !c.pushed;

const groups = new Map();
for (const c of rows) {
  const r = reason(c);
  groups.set(r, [...(groups.get(r) ?? []), c]);
}
console.log(
  byEmail
    ? `${rows.length} prospect(s) avec un email utilisable (le chiffre « À contacter », toute l'équipe)\n`
    : days
    ? `${rows.length} fiche(s) dont un contact avec email a été ajouté ou modifié depuis ${days} jour(s) (${rows.reduce((n, c) => n + c.recent, 0)} contact(s))\n`
    : `${rows.length} fiche(s) avec au moins 2 emails et 1 mobile (hors perdues et « Peu »)\n`
);
for (const [r, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`${String(list.length).padStart(4)}  ${r}`);
  const owners = [...new Set(list.map((c) => c.owner ?? "personne"))].map((o) => `${o} : ${list.filter((c) => (c.owner ?? "personne") === o).length}`).join(", ");
  console.log(`        responsables : ${owners}`);
  const noTier = list.filter((c) => !c.tier).length;
  const tri = list.filter(inTri).length;
  if (tri) console.log(`        dont ${tri} encore dans Tri › À contacter (il manque le 2e email ou un mobile 06/07, ou « Terminé »)`);
  if (noTier) console.log(`        dont ${noTier} sans Tier : visibles seulement dans la liste « CA non indiqué »`);
  console.log(`        ex. ${list.slice(0, 8).map((c) => c.name).join(" · ")}${list.length > 8 ? " …" : ""}\n`);
}
await prisma.$disconnect();
