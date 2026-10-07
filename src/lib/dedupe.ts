export const normalizeName = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export const domainOf = (w: string | null | undefined) =>
  (w ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");

/** Nom provisoire tiré du domaine (« www.boutique-velo.fr » → « Boutique Velo ») ; remplacé par le vrai nom à l'enrichissement. */
/** Texte qui est une adresse de site (« http://boutique.fr/ », « www.boutique.fr ») et pas un nom : « S.O.S » ou « Ma Boutique » n'en sont pas. */
export const looksLikeUrl = (v: string) => /^(https?:\/\/)?(www\.)?(([a-z0-9-]+\.)+[a-z]{2,}|localhost)(:\d+)?(\/\S*)?$/i.test(v.trim());

export function nameFromDomain(website: string | null | undefined): string {
  const host = (website ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase();
  const label = host.split(".").slice(0, -1).join(" ") || host;
  return label.replace(/[-_.]+/g, " ").replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase()).trim();
}
