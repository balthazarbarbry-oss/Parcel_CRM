import { linksToText } from "@/lib/mailHtml";

/**
 * Lien vers un brouillon Gmail pré-rempli (destinataire, objet, corps) — l'envoi final reste manuel.
 * La fenêtre de rédaction de Gmail ne prend que du texte : un lien de modèle « [texte](https://…) » y devient « texte : https://… »
 * (adresse séparée par une espace, donc cliquable telle quelle).
 */
export function gmailComposeUrl(opts: { to: string; subject: string; body: string; authuser?: string | null }) {
  const params = new URLSearchParams({ view: "cm", fs: "1", to: opts.to, su: opts.subject, body: linksToText(opts.body) });
  if (opts.authuser) params.set("authuser", opts.authuser);
  return `https://mail.google.com/mail/?${params.toString()}`;
}
