import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { reachOf, statusKey, statusLabel } from "@/lib/labels";

export const dynamic = "force-dynamic";

const columns = [
  { header: "Entreprise", key: "name", width: 28 },
  { header: "Raison sociale", key: "legalName", width: 24 },
  { header: "Secteur", key: "sector", width: 18 },
  { header: "Site web", key: "website", width: 26 },
  { header: "Effectif", key: "size", width: 12 },
  { header: "Ville", key: "city", width: 16 },
  { header: "Score", key: "score", width: 8 },
  { header: "SIREN", key: "siren", width: 14 },
  { header: "NAF", key: "naf", width: 10 },
  { header: "CA", key: "revenue", width: 14 },
  { header: "Année CA", key: "revenueYear", width: 10 },
  { header: "Adresse", key: "address", width: 30 },
  { header: "Code postal", key: "postalCode", width: 12 },
  { header: "LinkedIn", key: "linkedin", width: 26 },
  { header: "Tags", key: "tags", width: 20 },
  { header: "Statut", key: "status", width: 18 },
  { header: "Notes", key: "notes", width: 30 },
  { header: "Contact", key: "contactName", width: 20 },
  { header: "Email contact", key: "contactEmail", width: 24 },
  { header: "Téléphone contact", key: "contactPhone", width: 16 },
  { header: "Fonction contact", key: "contactRole", width: 16 },
];

export async function GET() {
  if (!(await currentUser())) return new Response("Non connecté", { status: 401 });
  const companies = await prisma.company.findMany({
    orderBy: { name: "asc" },
    include: { contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] } },
  });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Entreprises");
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true };

  for (const c of companies) {
    const contact = c.contacts[0];
    sheet.addRow({
      name: c.name,
      legalName: c.legalName ?? "",
      sector: c.sector ?? "",
      website: c.website ?? "",
      size: c.size ?? "",
      city: c.city ?? "",
      score: c.score ?? "",
      siren: c.siren ?? "",
      naf: c.naf ?? "",
      revenue: c.revenue ?? "",
      revenueYear: c.revenueYear ?? "",
      address: c.address ?? "",
      postalCode: c.postalCode ?? "",
      linkedin: c.linkedin ?? "",
      tags: c.tags.join(", "),
      // Statut affiché : calculé pour un prospect (à contacter, à appeler, les deux ou sans statut), « Archivée » pour une pertinence « Peu ».
      status: statusLabel(statusKey(c, reachOf(c.contacts))),
      notes: c.notes ?? "",
      contactName: contact?.name ?? "",
      contactEmail: contact?.email ?? "",
      contactPhone: contact?.phone ?? "",
      contactRole: contact?.role ?? "",
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();

  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="entreprises.xlsx"',
    },
  });
}
