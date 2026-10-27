/**
 * Pain points : les gros problèmes de vente d'une boutique que Parcel résout, plus précis que « taux de conversion » ou « panier moyen ».
 * Une grille commune range les problèmes récurrents par segment : secteur du CRM (racine) › sous-secteur › sous-sous-secteur
 * (Sport & outdoor › Vélo › VTT). Une fiche choisit son segment, coche les problèmes de ce segment et de ses parents, en ajoute à la main,
 * et précise chacun d'une note. Rien ici ne touche la base : types et calculs partagés entre le serveur et l'écran.
 */
export type PainProblem = {
  id: string;
  text: string;
  /** Moment du parcours d'achat (PAIN_MOMENTS). */
  moment?: string;
  /** Ce que vit le client. */
  description?: string;
  /** Question de découverte à poser au prospect. */
  question?: string;
  /** Ce que Parcel apporte (ou ses limites). */
  answer?: string;
};
/** Segment ; une racine de secteur peut porter la pertinence du secteur pour Parcel et sa vigilance. */
export type PainNode = { id: string; name: string; parentId: string | null; problems: PainProblem[]; fit?: string; caution?: string };
/** Pain point d'une fiche : repris de la grille (problemId) ou écrit à la main ; `note` : la précision propre à cette boutique. */
export type CompanyPain = { id: string; problemId: string | null; text: string; note: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const PAIN_MOMENTS = ["Avant l'achat", "Pendant l'achat", "Après l'achat"];
const momentRank = (m: string | undefined) => {
  const i = PAIN_MOMENTS.findIndex((x) => same(x, m ?? ""));
  return i < 0 ? PAIN_MOMENTS.length : i;
};
/** Problèmes dans l'ordre du parcours d'achat (avant, pendant, après), puis ceux sans moment. */
export const byMoment = (list: PainProblem[]) => [...list].sort((a, b) => momentRank(a.moment) - momentRank(b.moment));

/** Problème de la grille retenu par une fiche (null s'il a été supprimé de la grille, ou pour un pain point écrit à la main). */
export const gridProblem = (grid: PainNode[], id: string | null) => (id ? (grid.flatMap((n) => n.problems).find((p) => p.id === id) ?? null) : null);

/** Ligne d'un fichier de problèmes par secteur (Secteur ; Pertinence pour Parcel ; Moment ; Problème ; Description ; Question ; Apport ; Vigilance). */
export type PainRow = { sector: string; fit: string; moment: string; text: string; description: string; question: string; answer: string; caution: string };

/**
 * Fusionne des lignes importées dans la grille : chaque secteur a sa racine (créée au besoin), chaque problème est retrouvé par son texte
 * (complété) ou ajouté. Une case vide du fichier n'efface rien.
 */
export function mergePainRows(nodes: PainNode[], rows: PainRow[], newId: () => string) {
  const out = nodes.map((n) => ({ ...n, problems: [...n.problems] }));
  let added = 0;
  let updated = 0;
  for (const r of rows) {
    let root = rootFor(out, r.sector);
    if (!root) {
      root = { id: newId(), name: r.sector, parentId: null, problems: [] };
      out.push(root);
    }
    if (r.fit) root.fit = r.fit;
    if (r.caution) root.caution = r.caution;
    const fields = Object.fromEntries(Object.entries({ moment: r.moment, description: r.description, question: r.question, answer: r.answer }).filter(([, v]) => v));
    const i = root.problems.findIndex((p) => same(p.text, r.text));
    if (i >= 0) {
      root.problems[i] = { ...root.problems[i], ...fields };
      updated++;
    } else {
      root.problems.push({ id: newId(), text: r.text, ...fields });
      added++;
    }
  }
  return { nodes: out, added, updated, sectors: new Set(rows.map((r) => rootFor(out, r.sector)!.id)).size };
}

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
export const painText = (grid: PainNode[], p: CompanyPain) => gridProblem(grid, p.problemId)?.text ?? p.text;

export const parsePains = (v: unknown): CompanyPain[] => (Array.isArray(v) ? (v as CompanyPain[]).filter((p) => p && typeof p.text === "string") : []);

/**
 * Moments d'achat mis en avant selon la fonction du contact (le focus du mail) : le dirigeant et l'e-commerce d'abord ce qui fait vendre
 * (pendant l'achat), le marketing et le merchandising ce qui fait choisir (avant), le SAV l'après-vente. Les familles sont celles de rolePitch.
 */
const ROLE_MOMENTS: Record<string, string[]> = {
  DIRIGEANT: ["Pendant l'achat", "Avant l'achat", "Après l'achat"],
  ECOMMERCE: ["Pendant l'achat", "Avant l'achat", "Après l'achat"],
  TECH: ["Pendant l'achat", "Avant l'achat", "Après l'achat"],
  DIGITAL: ["Avant l'achat", "Pendant l'achat", "Après l'achat"],
  MARKETING: ["Avant l'achat", "Pendant l'achat", "Après l'achat"],
  MERCHANDISING: ["Avant l'achat", "Pendant l'achat", "Après l'achat"],
  SERVICE_CLIENT: ["Après l'achat", "Avant l'achat", "Pendant l'achat"],
};
/** Problème que Parcel ne résout pas (« Hors périmètre ») : jamais mis en avant dans un mail ; un effet indirect ou limité passe en dernier. */
const OUT_OF_SCOPE = /^hors p[ée]rim[eè]tre/i;
const WEAK = /^(effet indirect|limit[ée])/i;

/**
 * Problème mis en avant dans le mail n° `step` + 1 à ce contact (0 : Mail 1, 1 : Relance 1…) : chaque relance parle d'un autre problème.
 * D'abord les pain points retenus sur la fiche, puis ceux de son segment (du plus précis au secteur), dans l'ordre du focus de la fonction.
 */
export function mailPain(
  grid: PainNode[],
  company: { sector?: string | null; painSegmentId?: string | null; painPoints?: unknown },
  family: string,
  step: number
): PainProblem | null {
  const retained = parsePains(company.painPoints).map((p) => gridProblem(grid, p.problemId) ?? { id: p.id, text: p.text });
  const path = pathTo(grid, company.painSegmentId);
  const nodes = (path.length ? path : pathTo(grid, rootFor(grid, company.sector)?.id)).reverse();
  const order = ROLE_MOMENTS[family] ?? PAIN_MOMENTS;
  const rank = (p: PainProblem) => (WEAK.test(p.answer ?? "") ? 10 : 0) + (order.findIndex((m) => same(m, p.moment ?? "")) + 1 || 4);
  const fromGrid = nodes.flatMap((n) => n.problems.filter((p) => !OUT_OF_SCOPE.test(p.answer ?? "")).sort((a, b) => rank(a) - rank(b)));
  const list = [...retained, ...fromGrid].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i);
  return list.length ? list[Math.max(0, step) % list.length] : null;
}
