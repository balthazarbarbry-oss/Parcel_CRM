/** Saisie des coordonnées : on retrouve le numéro ou l'adresse dans ce qui est collé (« Tél : +33 (0)6 12 34 56 78 », « Léa <lea@x.fr> ») et on l'écrit toujours de la même façon. */

const FR = /^0[1-9]\d{8}$/;
const spaced = (national: string) => national.replace(/(\d{2})(?=\d)/g, "$1 ").trim();

/** Numéro mis au format « 06 12 34 56 78 » (France) ou « +32… » (international), ou une erreur lisible. */
export function parsePhone(raw: string): { value: string } | { error: string } {
  const text = String(raw ?? "").replace(/\(0\)/g, "");
  const found = text.match(/(?:\+|00)?\d[\d\s.\-()/]{5,}\d/);
  if (!found) return { error: "Numéro de téléphone invalide : aucun numéro trouvé" };
  let digits = found[0].replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+33") && digits.length === 12) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("33") && digits.length === 11) digits = `0${digits.slice(2)}`;
  else if (/^[1-9]\d{8}$/.test(digits)) digits = `0${digits}`;
  if (FR.test(digits)) return { value: spaced(digits) };
  if (digits.startsWith("+") && /^\+\d{8,15}$/.test(digits)) return { value: digits };
  return { error: "Numéro de téléphone invalide : 10 chiffres attendus (06 12 34 56 78) ou un numéro international (+32…)" };
}

/** Adresse email en minuscules, retrouvée dans « Nom <adresse> » ou « mailto:adresse », ou une erreur lisible. */
export function parseEmail(raw: string): { value: string } | { error: string } {
  const found = String(raw ?? "").match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
  return found ? { value: found[0].toLowerCase() } : { error: "Adresse email invalide" };
}

/** Version indulgente pour les formulaires : la valeur normalisée si on la reconnaît, sinon ce qui a été saisi (rien n'est refusé). */
export const cleanPhone = (raw: string | null | undefined) => {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const p = parsePhone(v);
  return "value" in p ? p.value : v;
};
export const cleanEmail = (raw: string | null | undefined) => {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const p = parseEmail(v);
  return "value" in p ? p.value : v;
};
