import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { normalizeText } from "@/lib/sectors";

/**
 * Nettoyage des boutiques PrestaShop : trois règles, jamais appliquées aux clients en suivi (démo planifiée et après).
 * - inactif : chiffre d'affaires de la dernière année publiée égal à 0 (une année récente ; un CA inconnu ne compte jamais) ;
 * - secteurs : Cadeaux, Mode et Alimentation, sauf les exceptions (sport et vêtements techniques ; compléments, animaux, aliments techniques) ;
 * - trafic : pratiquement aucun visiteur (tranche de popularité la plus basse, ou moins de 500 visites par mois quand c'est connu).
 * Les fiches vont à la corbeille (30 jours) : le tri se fait en code pour les exceptions, et la page montre ce qui part ET ce qui est gardé.
 */
export const CLEANUP_RULES = ["inactif", "secteurs", "trafic"] as const;
export type CleanupRule = (typeof CLEANUP_RULES)[number];
export const isCleanupRule = (v: string): v is CleanupRule => (CLEANUP_RULES as readonly string[]).includes(v);

export const MIN_REVENUE_YEAR = "2023";
export const NO_TRAFFIC_RANK = 50_000_000;
export const MIN_MONTHLY_VISITS = 500;
const REMOVED_SECTORS = ["Mode & accessoires", "Alimentation & boissons"];

export const CLEANUP_SELECT = { id: true, name: true, legalName: true, website: true, sector: true, tags: true, revenue: true, revenueYear: true, monthlyVisits: true, trafficRank: true } satisfies Prisma.CompanySelect;
export type CleanupRow = Prisma.CompanyGetPayload<{ select: typeof CLEANUP_SELECT }>;

const PRESTA: Prisma.CompanyWhereInput = { cms: "PRESTASHOP", status: { notIn: FOLLOW_STATUSES } };

export function cleanupWhere(rule: CleanupRule): Prisma.CompanyWhereInput {
  const own: Prisma.CompanyWhereInput =
    rule === "inactif"
      ? { revenue: 0, revenueYear: { gte: MIN_REVENUE_YEAR } }
      : rule === "secteurs"
        ? { OR: [{ sector: { in: REMOVED_SECTORS } }, { sector: { contains: "cadeau", mode: "insensitive" } }] }
        : { OR: [{ trafficRank: { gte: NO_TRAFFIC_RANK } }, { monthlyVisits: { lt: MIN_MONTHLY_VISITS } }] };
  return { AND: [PRESTA, own] };
}

// Mots qui sauvent une fiche (sans accents). Un mot de 5 lettres ou plus compte même collé à un autre (« monsportstore ») ; plus court, il doit être un mot entier.
const KEEP_WORDS = {
  "Mode & accessoires": {
    label: "sport ou vêtements techniques",
    words: ["sport", "running", "trail", "outdoor", "randonnee", "rando", "montagne", "ski", "snowboard", "surf", "velo", "cyclisme", "cycliste", "fitness", "yoga", "golf", "tennis", "padel", "rugby", "foot", "football", "basket", "natation", "plongee", "escalade", "equitation", "peche", "chasse", "camping", "workwear", "technique", "thermique", "softshell", "impermeable", "travail", "securite"],
  },
  "Alimentation & boissons": {
    label: "compléments, animaux ou aliments techniques",
    words: ["complement", "nutrition", "proteine", "whey", "vitamine", "creatine", "dietetique", "sportive", "energetique", "animaux", "animal", "croquette", "chien", "chat", "canin", "felin", "veterinaire", "technique"],
  },
} as const;

/** Pourquoi la fiche est gardée malgré la règle (null : elle part). Seule la règle « secteurs » a des exceptions. */
export function cleanupKeep(rule: CleanupRule, r: CleanupRow): string | null {
  if (rule !== "secteurs") return null;
  const family = KEEP_WORDS[r.sector as keyof typeof KEEP_WORDS];
  if (!family) return null;
  const host = (r.website ?? "").replace(/^https?:\/\//i, "").split("/")[0];
  const text = normalizeText([r.name, r.legalName, host, ...r.tags].filter(Boolean).join(" "));
  const tokens = text.split(" ");
  const word = family.words.find((w) => (w.length >= 5 ? text.includes(w) : tokens.includes(w)));
  return word ? `${family.label} (« ${word} »)` : null;
}

/** Tout ce que la règle touche, réparti entre les fiches qui partent et celles qui sont gardées. */
export async function cleanupPreview(rule: CleanupRule) {
  const rows = await prisma.company.findMany({ where: cleanupWhere(rule), select: CLEANUP_SELECT, orderBy: { id: "asc" } });
  const del: CleanupRow[] = [];
  const kept: { row: CleanupRow; why: string }[] = [];
  for (const row of rows) {
    const why = cleanupKeep(rule, row);
    if (why) kept.push({ row, why });
    else del.push(row);
  }
  return { del, kept };
}
