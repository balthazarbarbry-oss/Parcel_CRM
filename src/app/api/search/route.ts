import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { phonesOf, pickForChannel } from "@/lib/contactPlan";
import { reachOf, statusKey } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

export const dynamic = "force-dynamic";

export type SearchCompany = {
  id: string;
  name: string;
  city: string | null;
  sector: string | null;
  status: string;
  relevance: CompanyRelevance | null;
  /** Meilleur contact à appeler / à écrire / à joindre sur LinkedIn, s'il y en a un. */
  phone: string | null;
  callName: string | null;
  email: string | null;
  linkedin: string | null;
};
export type SearchContact = {
  id: string;
  name: string;
  role: string | null;
  companyId: string;
  companyName: string;
  phone: string | null;
  email: string | null;
  linkedin: string | null;
};

// Recherche sans accents ni majuscules, côté base (translate : pas d'extension Postgres à installer).
const ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ";
const PLAIN = "aaaaaaceeeeiiiinooooouuuuyyoa";
const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const folded = (sql: string) => `translate(lower(${sql}), '${ACCENTS}', '${PLAIN}')`;

/** Chiffres d'un numéro, en variantes 06… et 336… (pour retrouver un numéro saisi n'importe comment). */
function phoneDigits(q: string): string[] {
  if (!/^[\d\s+().-]+$/.test(q)) return [];
  const d = q.replace(/\D/g, "");
  if (d.length < 4) return [];
  if (d.startsWith("0033")) return [d.slice(2), `0${d.slice(4)}`];
  if (d.startsWith("33") && d.length >= 11) return [d, `0${d.slice(2)}`];
  if (d.startsWith("0") && d.length >= 9) return [d, `33${d.slice(1)}`];
  return [d];
}

/**
 * Recherche globale (⌘K) : entreprises et contacts, avec de quoi lancer un appel, un mail ou un message LinkedIn.
 * Chaque mot doit se retrouver quelque part (nom, raison sociale, ville, secteur, site, SIREN, étiquettes ; pour un contact : nom, fonction,
 * emails), sans tenir compte des accents ; un numéro de téléphone se retrouve quel que soit son format.
 */
export async function GET(request: Request) {
  if (!(await currentUser())) return Response.json({ companies: [], contacts: [] }, { status: 401 });
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ companies: [], contacts: [] });

  const words = norm(q).split(/\s+/).filter(Boolean).slice(0, 6);
  const digits = phoneDigits(q);
  const like = (i: number) => `'%' || $${i} || '%'`;
  const companyText = folded(`concat_ws(' ', c."name", c."legalName", c."city", c."sector", c."website", c."siren", array_to_string(c."tags", ' '))`);
  const contactText = folded(`concat_ws(' ', k."name", k."role", k."email", k."email2")`);
  const contactPhone = `regexp_replace(concat_ws(' ', k."phone", k."phone2"), '\\D', '', 'g')`;

  const [companyIds, contactIds] = await Promise.all([
    prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT c."id" FROM "Company" c WHERE ${words.map((_, i) => `${companyText} LIKE ${like(i + 1)}`).join(" AND ")} LIMIT 60`,
      ...words
    ),
    digits.length
      ? prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT k."id" FROM "Contact" k WHERE ${digits.map((_, i) => `${contactPhone} LIKE ${like(i + 1)}`).join(" OR ")} LIMIT 20`, ...digits)
      : prisma.$queryRawUnsafe<{ id: string }[]>(
          `SELECT k."id" FROM "Contact" k WHERE ${words.map((_, i) => `${contactText} LIKE ${like(i + 1)}`).join(" AND ")} LIMIT 20`,
          ...words
        ),
  ]);

  const [companies, contacts] = await Promise.all([
    prisma.company.findMany({ where: { id: { in: companyIds.map((r) => r.id) } }, include: { contacts: true } }),
    prisma.contact.findMany({
      where: { id: { in: contactIds.map((r) => r.id) } },
      orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }],
      take: 8,
      include: { company: { select: { id: true, name: true, linkedin: true } } },
    }),
  ]);

  // Les noms qui commencent par la saisie, puis ceux qui la contiennent, avant les correspondances par secteur, ville, site… ; puis la pertinence.
  const needle = norm(q);
  const rank = (name: string) => (norm(name).startsWith(needle) ? 0 : norm(name).includes(needle) ? 1 : 2);
  const relRank = (r: CompanyRelevance | null) => (r === "EXTREMELY" ? 0 : r === "VERY" ? 1 : r === "MEDIUM" ? 2 : r === null ? 3 : 4);
  const ranked = [...companies]
    .sort((a, b) => rank(a.name) - rank(b.name) || relRank(a.relevance) - relRank(b.relevance) || a.name.localeCompare(b.name, "fr"))
    .slice(0, 10);

  return Response.json({
    companies: ranked.map((c): SearchCompany => {
      const call = pickForChannel(c.contacts, "CALL");
      const mail = pickForChannel(c.contacts, "EMAIL");
      const li = pickForChannel(c.contacts, "LINKEDIN");
      return {
        id: c.id,
        name: c.name,
        city: c.city,
        sector: c.sector,
        // Statut affiché : calculé pour un prospect (à contacter, à appeler, les deux ou sans statut), « ARCHIVED » pour une pertinence « Peu ».
        status: statusKey(c, reachOf(c.contacts)),
        relevance: c.relevance,
        phone: call ? (phonesOf(call)[0] ?? null) : null,
        callName: call?.name ?? null,
        email: mail ? (mail.email ?? mail.email2) : null,
        linkedin: li?.linkedin ?? c.linkedin,
      };
    }),
    contacts: contacts.map(
      (k): SearchContact => ({
        id: k.id,
        name: k.name,
        role: k.role,
        companyId: k.company.id,
        companyName: k.company.name,
        phone: phonesOf(k)[0] ?? null,
        email: k.email ?? k.email2,
        linkedin: k.linkedin ?? k.company.linkedin,
      })
    ),
  });
}
