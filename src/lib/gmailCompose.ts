/** Lien vers un brouillon Gmail pré-rempli (destinataire, objet, corps) — l'envoi final reste manuel. */
export function gmailComposeUrl(opts: { to: string; subject: string; body: string; authuser?: string | null }) {
  const params = new URLSearchParams({ view: "cm", fs: "1", to: opts.to, su: opts.subject, body: opts.body });
  if (opts.authuser) params.set("authuser", opts.authuser);
  return `https://mail.google.com/mail/?${params.toString()}`;
}
