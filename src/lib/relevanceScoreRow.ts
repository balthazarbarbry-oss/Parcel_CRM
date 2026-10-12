import { scoreCompany, type Suggestion } from "@/lib/relevanceScore";
import { suggestSector } from "@/lib/sectors";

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
};

/** Score de pertinence Parcel d'une fiche : le secteur libre est d'abord rattaché au secteur standard du CRM. */
export const suggestionFor = (row: ScoreRow): Suggestion => scoreCompany({ ...row, sector: suggestSector(row.sector) ?? row.sector });
