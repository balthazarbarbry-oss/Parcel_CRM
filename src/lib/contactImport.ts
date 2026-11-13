import { normalizeName } from "@/lib/dedupe";
import { cleanEmail, cleanPhone } from "@/lib/contactInput";

/**
 * Listes › Entreprises › « Ajouter des contacts aux fiches » : un fichier par entreprise (« Entreprise », puis « Nom prénom 1 », « Poste 1 »,
 * « Mail 1 », « Numéro 1 », « Nom prénom 2 »… ; ou un contact par ligne : « Contact », « Fonction », « Email », « Téléphone »).
 * Chaque entreprise est retrouvée par son nom exact (accents, majuscules et ponctuation près) ; rien n'est écrasé.
 */

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const COMPANY = ["entreprise", "societe", "company", "nom entreprise", "nom de l entreprise", "marque", "boutique", "enseigne"];
const FIELDS = {
  name: ["nom prenom", "prenom nom", "nom et prenom", "contact", "nom contact", "nom du contact", "interlocuteur", "personne"],
  role: ["poste", "fonction", "role", "titre"],
  email: ["mail", "email", "e mail", "adresse mail", "adresse email"],
  phone: ["numero", "telephone", "tel", "portable", "mobile", "phone"],
  linkedin: ["linkedin", "profil linkedin"],
} as const;
type Field = keyof typeof FIELDS;

export type FileContact = { name: string; role: string | null; email: string | null; email2: string | null; phone: string | null; phone2: string | null; linkedin: string | null };
export type FileCompany = { company: string; contacts: FileContact[] };

/** Deux valeurs dans une case (« +33 6… | +33 7… ») : la première, puis la seconde en 2e numéro ou 2e mail. */
const two = (v: string) => v.split(/\s*[|;\n]\s*|\s+\/\s+/).filter(Boolean).slice(0, 2);

export function contactsByCompany(raw: Record<string, string>[]): FileCompany[] {
  const headers = Object.keys(raw[0] ?? {});
  const companyCol = headers.find((h) => COMPANY.includes(norm(h)));
  if (!companyCol) throw new Error("Colonne « Entreprise » introuvable : la première ligne doit contenir les en-têtes.");
  // Colonnes de chaque contact de la ligne : n° du contact → champ → en-tête.
  const slots = new Map<number, Partial<Record<Field, string>>>();
  for (const h of headers) {
    const [, base, n] = norm(h).match(/^(.*?)(?: (\d+))?$/)!;
    const field = (Object.keys(FIELDS) as Field[]).find((f) => (FIELDS[f] as readonly string[]).includes(base));
    if (field) slots.set(Number(n ?? 0), { ...slots.get(Number(n ?? 0)), [field]: h });
  }
  const order = [...slots.keys()].sort((a, b) => a - b).map((n) => slots.get(n)!);
  if (!order.some((s) => s.name)) throw new Error("Colonnes des contacts introuvables : « Nom prénom 1 », « Poste 1 », « Mail 1 », « Numéro 1 »… (ou « Contact », « Fonction », « Email », « Téléphone »).");

  const out = new Map<string, FileCompany>();
  for (const r of raw) {
    const company = r[companyCol]?.trim();
    if (!company) continue;
    const entry = out.get(normalizeName(company)) ?? { company, contacts: [] };
    out.set(normalizeName(company), entry);
    for (const s of order) {
      const get = (f: Field) => (s[f] ? (r[s[f]!] ?? "").trim() : "");
      const name = get("name");
      if (!name) continue;
      const [email, email2] = two(get("email")).map(cleanEmail);
      const [phone, phone2] = two(get("phone")).map(cleanPhone);
      entry.contacts.push({ name, role: get("role") || null, email: email ?? null, email2: email2 ?? null, phone: phone ?? null, phone2: phone2 ?? null, linkedin: get("linkedin") || null });
    }
  }
  return [...out.values()].filter((c) => c.contacts.length);
}

type Existing = { id: string; name: string; email: string | null; email2: string | null; phone: string | null; phone2: string | null; role: string | null; linkedin: string | null };
export type ContactPlan = {
  creates: { companyId: string; company: string; contact: FileContact; primary: boolean }[];
  updates: { id: string; company: string; name: string; data: Partial<Omit<FileContact, "name">> }[];
  known: number;
  unmatched: string[];
  ambiguous: string[];
};

const phoneKey = (p: string | null) => (p ?? "").replace(/\D/g, "").slice(-9);
const emailKey = (e: string | null) => (e ?? "").trim().toLowerCase();

/**
 * Ce que l'import ferait : une personne déjà sur la fiche (même nom, même mail ou même numéro) est seulement complétée (poste, mail,
 * numéro ou LinkedIn manquants ; rien n'est remplacé) ; sinon elle est ajoutée. Entreprise introuvable ou en double dans le CRM : rien.
 */
export function planContactImport(file: FileCompany[], companies: { id: string; name: string; contacts: Existing[] }[]): ContactPlan {
  const byName = new Map<string, typeof companies>();
  for (const c of companies) byName.set(normalizeName(c.name), [...(byName.get(normalizeName(c.name)) ?? []), c]);
  const plan: ContactPlan = { creates: [], updates: [], known: 0, unmatched: [], ambiguous: [] };

  for (const f of file) {
    const found = byName.get(normalizeName(f.company)) ?? [];
    if (found.length !== 1) {
      (found.length ? plan.ambiguous : plan.unmatched).push(f.company);
      continue;
    }
    const co = found[0];
    // Les personnes de la fiche, et celles déjà ajoutées depuis le fichier (un doublon dans le fichier n'est ajouté qu'une fois).
    const pool: (Existing & { planned?: FileContact })[] = co.contacts.map((c) => ({ ...c }));
    for (const c of f.contacts) {
      const emails = [c.email, c.email2].map(emailKey).filter(Boolean);
      const phones = [c.phone, c.phone2].map(phoneKey).filter(Boolean);
      const same = pool.find(
        (p) =>
          normalizeName(p.name) === normalizeName(c.name) ||
          [p.email, p.email2].some((e) => e && emails.includes(emailKey(e))) ||
          [p.phone, p.phone2].some((x) => x && phones.includes(phoneKey(x)))
      );
      if (!same) {
        const contact = { ...c };
        plan.creates.push({ companyId: co.id, company: co.name, contact, primary: pool.length === 0 });
        pool.push({ id: "", ...contact, planned: contact });
        continue;
      }
      // Déjà là : on remplit seulement ce qui manque, sans reprendre un mail ou un numéro qu'une autre personne de la fiche a déjà.
      const taken = (k: "email" | "phone", v: string) =>
        pool.some((p) => (k === "email" ? [p.email, p.email2].some((e) => emailKey(e) === emailKey(v)) : [p.phone, p.phone2].some((x) => phoneKey(x) === phoneKey(v))));
      const data: ContactPlan["updates"][number]["data"] = {};
      if (!same.role && c.role) data.role = c.role;
      if (!same.linkedin && c.linkedin) data.linkedin = c.linkedin;
      for (const v of [c.email, c.email2]) {
        if (!v || taken("email", v)) continue;
        if (!same.email && !data.email) data.email = v;
        else if (!same.email2 && !data.email2) data.email2 = v;
      }
      for (const v of [c.phone, c.phone2]) {
        if (!v || taken("phone", v)) continue;
        if (!same.phone && !data.phone) data.phone = v;
        else if (!same.phone2 && !data.phone2) data.phone2 = v;
      }
      if (!Object.keys(data).length) {
        plan.known++;
        continue;
      }
      Object.assign(same, data);
      if (same.planned) Object.assign(same.planned, data);
      else plan.updates.push({ id: same.id, company: co.name, name: same.name, data });
    }
  }
  return plan;
}
