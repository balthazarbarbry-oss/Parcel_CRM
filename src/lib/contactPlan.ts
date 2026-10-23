import type { CompanyRelevance } from "@/generated/prisma";
import type { Channel } from "@/lib/outcomes";

/** Ce dont le moteur de séquences a besoin pour choisir qui contacter, et par quel canal. */
export type PlanContact = {
  id: string;
  name: string;
  email: string | null;
  email2: string | null;
  phone: string | null;
  phone2: string | null;
  linkedin: string | null;
  isPrimary: boolean;
  isDecisionMaker: boolean;
  stoppedChannels: string[];
  createdAt: Date;
};

export const SEQUENCE_CHANNELS: Channel[] = ["EMAIL", "CALL", "LINKEDIN"];

/** Un contact « Contact » est un espace réservé créé sans vrai nom. */
export const hasRealName = (name: string | null | undefined) => !!name && name.trim() !== "" && name.trim().toLowerCase() !== "contact";

/** Décideur d'abord, puis contact principal, puis ordre de création. */
export function sortContacts<T extends Pick<PlanContact, "isDecisionMaker" | "isPrimary" | "createdAt">>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      Number(b.isDecisionMaker) - Number(a.isDecisionMaker) ||
      Number(b.isPrimary) - Number(a.isPrimary) ||
      a.createdAt.getTime() - b.createdAt.getTime()
  );
}

/** Numéro au format international sans « + » (33612345678), pour WhatsApp. */
export function intlNumber(phone: string): string | null {
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `33${d.slice(1)}`;
  return d.length >= 10 ? d : null;
}
/** Lien WhatsApp (wa.me) d'un numéro, avec un message pré-rempli facultatif ; null si le numéro est inutilisable. */
export function whatsappUrl(phone: string | null | undefined, text?: string): string | null {
  const n = phone ? intlNumber(phone) : null;
  return n ? `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null;
}
export const isMobileNumber = (phone: string | null | undefined) => !!phone && /^33[67]/.test(intlNumber(phone) ?? "");

/** Numéros du contact, mobile en premier (plus de chances de joindre la personne). */
export function phonesOf(c: Pick<PlanContact, "phone" | "phone2">): string[] {
  const list = [c.phone, c.phone2].filter((p): p is string => !!p);
  return list.sort((a, b) => Number(isMobileNumber(b)) - Number(isMobileNumber(a)));
}

/** Le contact peut-il être prospecté sur ce canal (donnée disponible, canal pas arrêté) ? */
export function eligibleFor(c: PlanContact, channel: Channel): boolean {
  if (c.stoppedChannels.includes(channel)) return false;
  if (channel === "CALL") return !!(c.phone || c.phone2);
  if (channel === "EMAIL") return !!(c.email || c.email2);
  // WhatsApp : seulement un portable (06 / 07).
  if (channel === "WHATSAPP") return isMobileNumber(c.phone) || isMobileNumber(c.phone2);
  return !!c.linkedin || hasRealName(c.name);
}

/** 1 contact actif par canal, 2 pour les entreprises très pertinentes (avec décalage entre les deux). */
export const maxActiveContacts = (relevance: CompanyRelevance | null | undefined) =>
  relevance === "EXTREMELY" || relevance === "VERY" ? 2 : 1;

/**
 * Contact à viser à ce tour (relance) sur un canal : parmi ceux qu'on peut joindre, celui à qui on a parlé il y a le plus longtemps
 * (jamais = d'abord ; à égalité, l'ordre habituel : décideur, principal, plus ancien). `last` : dernier contact par identifiant (ms).
 */
export function nextForChannel<T extends PlanContact>(contacts: T[], channel: Channel, last: ReadonlyMap<string, number>): T | null {
  return sortContacts(contacts).filter((c) => eligibleFor(c, channel)).sort((a, b) => (last.get(a.id) ?? 0) - (last.get(b.id) ?? 0))[0] ?? null;
}

/** Contact à cibler en premier sur un canal : décideur d'abord ; sur LinkedIn, ceux qui ont un profil personnel d'abord. */
export function pickForChannel<T extends PlanContact>(contacts: T[], channel: Channel): T | null {
  const pool = sortContacts(contacts).filter((c) => eligibleFor(c, channel));
  if (channel === "LINKEDIN") pool.sort((a, b) => Number(!!b.linkedin) - Number(!!a.linkedin));
  return pool[0] ?? null;
}
