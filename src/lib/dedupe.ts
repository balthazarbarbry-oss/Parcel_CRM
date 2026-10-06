export const normalizeName = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export const domainOf = (w: string | null | undefined) =>
  (w ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");

/** Nom provisoire tiré du domaine (« www.boutique-velo.fr » → « Boutique Velo ») ; remplacé par le vrai nom à l'enrichissement. */
export function nameFromDomain(website: string | null | undefined): string {
  const host = (website ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase();
  const label = host.split(".").slice(0, -1).join(" ") || host;
  return label.replace(/[-_.]+/g, " ").replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase()).trim();
}
