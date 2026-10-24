/**
 * Pain points : les gros problèmes de vente d'une boutique que Parcel résout, plus précis que « taux de conversion » ou « panier moyen ».
 * Une grille commune range les problèmes récurrents par segment : secteur du CRM (racine) › sous-secteur › sous-sous-secteur
 * (Sport & outdoor › Vélo › VTT). Une fiche choisit son segment, coche les problèmes de ce segment et de ses parents, en ajoute à la main,
 * et précise chacun d'une note. Rien ici ne touche la base : types et calculs partagés entre le serveur et l'écran.
 */
export type PainProblem = { id: string; text: string };
export type PainNode = { id: string; name: string; parentId: string | null; problems: PainProblem[] };
/** Pain point d'une fiche : repris de la grille (problemId) ou écrit à la main ; `note` : la précision propre à cette boutique. */
export type CompanyPain = { id: string; problemId: string | null; text: string; note: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const childrenOf = (grid: PainNode[], parentId: string | null) => grid.filter((n) => n.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name, "fr"));

/** Segment racine d'un secteur du CRM (même nom), s'il existe dans la grille. */
export const rootFor = (grid: PainNode[], sector: string | null | undefined) => (sector ? grid.find((n) => n.parentId === null && same(n.name, sector)) : undefined);

/** Chemin de la racine jusqu'au segment (vide s'il n'existe plus). */
export function pathTo(grid: PainNode[], id: string | null | undefined): PainNode[] {
  const out: PainNode[] = [];
  for (let n = grid.find((x) => x.id === id); n && out.length < 10; n = grid.find((x) => x.id === n!.parentId)) out.unshift(n);
  return out;
}

/** Le segment et tous ses descendants (pour une suppression). */
export function subtree(grid: PainNode[], id: string): Set<string> {
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of grid) {
      if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Texte à afficher : celui de la grille s'il a été reformulé depuis, sinon celui gardé sur la fiche. */
export const painText = (grid: PainNode[], p: CompanyPain) => (p.problemId ? grid.flatMap((n) => n.problems).find((x) => x.id === p.problemId)?.text : null) ?? p.text;

export const parsePains = (v: unknown): CompanyPain[] => (Array.isArray(v) ? (v as CompanyPain[]).filter((p) => p && typeof p.text === "string") : []);
