import { prisma } from "@/lib/prisma";

/**
 * Retrouver l'entreprise du CRM qui correspond à celle d'un profil LinkedIn, malgré les écarts d'écriture :
 * accents et majuscules (« Lumière » / « LUMIERE »), forme juridique (« SAS »), mots en plus (« Maison Lumière Paris »),
 * page LinkedIn (« /company/maison-lumiere ») ou site (« maisonlumiere.fr »).
 */
const LEGAL = new Set(["sas", "sasu", "sarl", "sa", "eurl", "sci", "snc", "inc", "ltd", "llc", "gmbh", "srl", "bv", "co", "cie"]);
const STOP = new Set(["the", "les", "des", "and", "et", "de", "du", "la", "le", "group", "groupe", "france", "paris", "official", "store", "shop", "boutique", "company"]);

export const normalizeCompany = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " et ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !LEGAL.has(w))
    .join(" ")
    .trim();

const compact = (s: string) => s.replace(/\s+/g, "");
const tokensOf = (s: string) => normalizeCompany(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
const domainRoot = (w: string | null) =>
  (w ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0]
    .split(".")
    .slice(0, -1)
    .join("")
    .replace(/[^a-z0-9]/g, "");
/** Identifiant lisible d'une page entreprise LinkedIn (« maison-lumiere »), sauf s'il est numérique (« 12345 »). */
const linkedinSlug = (url: string | null) => {
  const m = (url ?? "").match(/linkedin\.com\/company\/([^/?#]+)/i);
  const slug = m ? decodeURIComponent(m[1]).toLowerCase() : "";
  return /^\d+$/.test(slug) ? "" : slug;
};

export type CompanyMatch = { id: string; name: string; city: string | null; status: string; contacts: number; score: number; sameLinkedin: boolean };

const ACCENTS_FROM = "àâäáãåéèêëíìîïóòôöõúùûüçñÿ";
const ACCENTS_TO = "aaaaaaeeeeiiiiooooouuuucny";

export async function matchCompanies(opts: { name?: string | null; linkedinUrl?: string | null; limit?: number }): Promise<CompanyMatch[]> {
  const name = (opts.name ?? "").trim();
  const slug = linkedinSlug(opts.linkedinUrl ?? null);
  const slugWords = slug ? slug.split(/[-_]+/).join(" ") : "";
  const tokens = [...new Set([...tokensOf(name), ...tokensOf(slugWords)])].slice(0, 8);
  const whole = compact(normalizeCompany(name || slugWords));
  if (!tokens.length && !whole && !slug) return [];

  // Présélection en base (accents retirés), puis note fine ici.
  const patterns = [...tokens.map((t) => `%${t}%`), ...(whole.length >= 3 ? [`%${whole}%`] : [])];
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT c."id" FROM "Company" c
     WHERE translate(lower(c."name"), $1, $2) LIKE ANY ($3::text[])
        OR replace(translate(lower(c."name"), $1, $2), ' ', '') LIKE ANY ($3::text[])
        OR lower(coalesce(c."website", '')) LIKE ANY ($3::text[])
        OR ($4 <> '' AND lower(coalesce(c."linkedin", '')) LIKE '%/company/' || $4 || '%')
     LIMIT 80`,
    ACCENTS_FROM,
    ACCENTS_TO,
    patterns.length ? patterns : ["%__nothing__%"],
    slug
  );
  if (!rows.length) return [];
  const companies = await prisma.company.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, name: true, city: true, status: true, website: true, linkedin: true, _count: { select: { contacts: true } } },
  });

  const scored = companies.map((c) => {
    const cn = normalizeCompany(c.name);
    const cc = compact(cn);
    const cTokens = tokensOf(c.name);
    const sameLinkedin = !!slug && linkedinSlug(c.linkedin) === slug;
    let score = 0;
    if (sameLinkedin) score = 100;
    else if (whole && cc === whole) score = 95;
    else if (whole && whole.length >= 4 && (cc.includes(whole) || whole.includes(cc)) && cc.length >= 4) score = 75;
    const root = domainRoot(c.website);
    if (root && (root === whole || (slug && root === slug.replace(/[^a-z0-9]/g, "")))) score = Math.max(score, 85);
    if (tokens.length && cTokens.length) {
      const common = tokens.filter((t) => cTokens.includes(t)).length;
      score = Math.max(score, Math.round((common / Math.max(tokens.length, cTokens.length)) * 60));
    }
    return { id: c.id, name: c.name, city: c.city, status: c.status, contacts: c._count.contacts, score, sameLinkedin };
  });
  return scored
    .filter((m) => m.score >= 25)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"))
    .slice(0, opts.limit ?? 6);
}
