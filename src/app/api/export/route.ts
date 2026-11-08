import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await currentUser())) return new Response("Non connecté", { status: 401 });
  const companies = await prisma.company.findMany({
    orderBy: { name: "asc" },
    include: { contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } },
  });

  const csv = toCsv([
    ["name", "legal_name", "sector", "website", "size", "city", "score", "siren", "naf", "revenue", "revenue_year", "address", "postal_code", "linkedin", "instagram", "facebook", "status", "notes", "contact_name", "contact_email", "contact_phone", "contact_role"],
    ...companies.map((c) => {
      const contact = c.contacts[0];
      return [c.name, c.legalName, c.sector, c.website, c.size, c.city, c.score == null ? "" : String(c.score), c.siren, c.naf, c.revenue == null ? "" : String(c.revenue), c.revenueYear, c.address, c.postalCode, c.linkedin, c.instagram, c.facebook, c.status, c.notes, contact?.name, contact?.email, contact?.phone, contact?.role];
    }),
  ]);

  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="entreprises.csv"',
    },
  });
}
