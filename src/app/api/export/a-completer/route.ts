import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { companyCmsLabels, companyRelevanceLabels, companyRelevanceOrder, reachOf, statusKey, statusLabel } from "@/lib/labels";
import { TIER_NAMES, type Tier } from "@/lib/tierRules";

export const dynamic = "force-dynamic";

/** Moins de MIN mails ET moins de MIN numéros (adresses et numéros différents, tous contacts de la fiche confondus) : fiche à compléter. */
const MIN = 3;
const TIER_ORDER = ["T1", "T2", "T3"];

/**
 * Listes › Entreprises › Exporter › « Fiches à compléter » : les fiches à qui il manque des contacts, dans un Excel propre
 * (filtres, première ligne figée, lien vers la fiche). Sans les fiches archivées (« Peu ») ni perdues. Rangées par Tier, pertinence,
 * puis les plus vides d'abord.
 */
export async function GET(req: Request) {
  if (!(await currentUser())) return new Response("Non connecté", { status: 401 });
  const companies = await prisma.company.findMany({
    where: { status: { not: "LOST" }, OR: [{ relevance: null }, { relevance: { not: "LOW" } }] },
    include: { contacts: { orderBy: [{ isDecisionMaker: "desc" }, { isPrimary: "desc" }, { createdAt: "asc" }] }, assignedTo: { select: { displayName: true } } },
  });

  const rows = companies
    .map((c) => {
      const emails = new Set(c.contacts.flatMap((k) => [k.email, k.email2]).filter((v): v is string => !!v?.trim()).map((v) => v.trim().toLowerCase()));
      const phones = new Set(c.contacts.flatMap((k) => [k.phone, k.phone2]).filter((v): v is string => !!v?.trim()).map((v) => v.replace(/\D/g, "").slice(-9)));
      return { c, emails: emails.size, phones: phones.size };
    })
    .filter((r) => r.emails < MIN && r.phones < MIN)
    .sort(
      (a, b) =>
        rank(TIER_ORDER, a.c.tier) - rank(TIER_ORDER, b.c.tier) ||
        rank(companyRelevanceOrder, a.c.relevance) - rank(companyRelevanceOrder, b.c.relevance) ||
        a.emails + a.phones - (b.emails + b.phones) ||
        a.c.name.localeCompare(b.c.name, "fr")
    );

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Fiches à compléter", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Entreprise", key: "name", width: 28 },
    { header: "Tier", key: "tier", width: 9 },
    { header: "Pertinence", key: "relevance", width: 14 },
    { header: "Statut", key: "status", width: 20 },
    { header: "Secteur", key: "sector", width: 20 },
    { header: "Plateforme", key: "cms", width: 13 },
    { header: "Site web", key: "website", width: 28 },
    { header: "Ville", key: "city", width: 14 },
    { header: "Responsable", key: "owner", width: 14 },
    { header: "Mails", key: "emails", width: 8 },
    { header: "Numéros", key: "phones", width: 10 },
    { header: "Il manque", key: "missing", width: 22 },
    { header: "Décideur connu", key: "decider", width: 15 },
    { header: "Contacts déjà sur la fiche", key: "contacts", width: 44 },
    { header: "LinkedIn entreprise", key: "linkedin", width: 28 },
    { header: "Fiche CRM", key: "link", width: 14 },
  ];
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;

  const origin = new URL(req.url).origin;
  for (const { c, emails, phones } of rows) {
    const row = sheet.addRow({
      name: c.name,
      tier: c.tier && c.tier in TIER_NAMES ? TIER_NAMES[c.tier as Tier] : "",
      relevance: c.relevance ? companyRelevanceLabels[c.relevance] : "Non classée",
      status: statusLabel(statusKey(c, reachOf(c.contacts))),
      sector: c.sector ?? "",
      cms: c.cms ? companyCmsLabels[c.cms] : "",
      website: c.website ?? "",
      city: c.city ?? "",
      owner: c.assignedTo?.displayName ?? "",
      emails,
      phones,
      missing: [MIN - emails && `${MIN - emails} mail${MIN - emails > 1 ? "s" : ""}`, MIN - phones && `${MIN - phones} numéro${MIN - phones > 1 ? "s" : ""}`].filter(Boolean).join(", "),
      decider: c.contacts.some((k) => k.isDecisionMaker) ? "Oui" : "Non",
      contacts: c.contacts.map((k) => (k.role ? `${k.name} (${k.role})` : k.name)).join(" · "),
      linkedin: c.linkedin ?? "",
      link: { text: "Ouvrir", hyperlink: `${origin}/companies/${c.id}` },
    });
    row.getCell("link").font = { color: { argb: "FF2563EB" }, underline: true };
    for (const key of ["emails", "phones"] as const) {
      const cell = row.getCell(key);
      cell.alignment = { horizontal: "center" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: Number(cell.value) === 0 ? "FFFDE2E2" : "FFFEF3C7" } };
    }
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };

  const day = new Date().toISOString().slice(0, 10);
  return new Response(await wb.xlsx.writeBuffer(), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="fiches-a-completer-${day}.xlsx"`,
    },
  });
}

/** Position dans l'ordre voulu ; absent ou inconnu : à la fin. */
function rank(order: readonly string[], v: string | null) {
  const i = v ? order.indexOf(v) : -1;
  return i === -1 ? order.length : i;
}
