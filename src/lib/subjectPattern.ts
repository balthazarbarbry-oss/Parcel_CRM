// Fonctions pures du test d'objets (sans base de données) : vérifiées par scripts/subject-test-check.mjs.

export type SubjectStat = { subject: string; sent: number; replies: number; rate: number };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** « objet » tel qu'il apparaît dans l'historique, les [Variables] du modèle acceptant n'importe quel texte. */
export function subjectPattern(variant: string) {
  const parts = variant.trim().split(/\[[^\]]+\]/).map(escapeRe);
  return new RegExp(`«\\s*${parts.join(".+?")}\\s*»`, "i");
}

/** Meilleur taux de réponse (à égalité : le plus d'envois). */
export function bestIndex(stats: SubjectStat[]) {
  return stats.reduce((best, s, i) => (s.rate > stats[best].rate || (s.rate === stats[best].rate && s.sent > stats[best].sent) ? i : best), 0);
}

export const pct = (rate: number) => `${Math.round(rate * 100)} %`;
