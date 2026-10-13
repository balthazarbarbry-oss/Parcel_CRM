import { scoreCompany, type Suggestion } from "@/lib/relevanceScore";
import { OTHER_SECTOR, suggestSector } from "@/lib/sectors";
import { inferCategory } from "@/lib/shopCategory";

/** Les champs d'une fiche dont le score a besoin (colonne SQL ou objet Prisma). */
export type ScoreRow = {
  name: string | null;
  sector: string | null;
  tags?: string[] | null;
  website: string | null;
  productCount: number | null;
  avgPrice: number | null;
  monthlyVisits: number | null;
  cms: string | null;
  revenue: number | null;
  size: string | null;
  revenueYear?: string | null;
  trafficRank?: number | null;
  /** Catégorie lue sur la page d'accueil du site (shopCategory). */
  shopCategory?: string | null;
};

/**
 * Score de pertinence Parcel d'une fiche : le secteur libre est d'abord rattaché au secteur standard du CRM ; sans secteur utilisable
 * (vide, « Autre », texte inconnu), le secteur lu sur la page d'accueil du site, ou à défaut celui que le nom et l'adresse laissent deviner, sert d'estimation (annoncée, confiance en baisse).
 */
export function suggestionFor(row: ScoreRow): Suggestion {
  const own = suggestSector(row.sector);
  const usable = own && own !== OTHER_SECTOR ? own : null;
  const guess = usable ? null : (suggestSector(row.shopCategory) ?? inferCategory({ name: row.name ?? "", website: row.website, tags: row.tags ?? [] }));
  return scoreCompany({ ...row, sector: usable ?? guess ?? row.sector, sectorInferred: !!guess });
}
