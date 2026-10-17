/** Personnalisation des mails écrite par l'IA (voir lib/pitchVars) : types et lecture, utilisables à l'écran. */
export type PitchVars = {
  univers?: string;
  categorie?: string;
  casUsage?: string;
  questionClient?: string;
  typeProduits?: string;
  produit?: string;
  besoin?: string;
  produitA?: string;
  produitB?: string;
};
export const PITCH_KEYS: (keyof PitchVars)[] = ["univers", "categorie", "casUsage", "questionClient", "typeProduits", "produit", "besoin", "produitA", "produitB"];

/** Personnalisation lue sur la fiche (champ JSON), réduite aux champs connus. */
export function pitchOf(json: unknown): PitchVars {
  if (!json || typeof json !== "object") return {};
  const o = json as Record<string, unknown>;
  return Object.fromEntries(PITCH_KEYS.map((k) => [k, typeof o[k] === "string" ? (o[k] as string) : ""]).filter(([, v]) => v)) as PitchVars;
}

