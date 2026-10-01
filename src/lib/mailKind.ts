/**
 * Adresse personnelle ou boîte générique ? On le devine à la structure de l'adresse (partie avant le @), pour mettre en tête de la file
 * de mails les adresses des personnes (prenom.nom@, p.nom@, prenom@…) avant les boîtes partagées (contact@, info@, commercial@…).
 */
export type MailRank = 0 | 1 | 2 | 3;
export const MAIL_GENERIC: MailRank = 0;
export const MAIL_UNKNOWN: MailRank = 1;
export const MAIL_PERSONAL: MailRank = 2;
export const MAIL_NAMED: MailRank = 3;

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Noms de boîtes partagées (rôle, service, automate) : jamais une personne. */
const GENERIC = new Set(
  (
    "contact contacts contactez contactus info infos information informations hello hallo hi bonjour salut hey allo " +
    "support sav assistance help aide service services serviceclient serviceclients client clients customer customers customercare care " +
    "commercial commerciale commerce vente ventes sales sale achat achats purchasing marketing communication com presse press media medias " +
    "partenaire partenaires partenariat partenariats partner partners compta comptabilite comptable accounting finance facturation billing invoice invoices " +
    "devis quote commande commandes order orders boutique shop store magasin ecommerce eshop web webmaster site admin administration administratif " +
    "direction secretariat accueil reception bureau office team equipe staff rh hr recrutement recruitment jobs job emploi carrieres careers " +
    "noreply norep donotreply newsletter news mail email courrier postmaster abuse hostmaster dpo rgpd privacy legal juridique " +
    "logistique livraison expedition retour retours reclamation reclamations atelier studio agence societe entreprise company groupe group " +
    "general generale gestion production qualite technique tech it dev developpement hello-world test demo"
  ).split(/\s+/)
);

const letters = (s: string) => s.replace(/[^a-z]/g, "");

/**
 * Rang d'une adresse : 3 = elle reprend le nom du contact, 2 = a la forme d'une adresse de personne (prenom.nom, p.nom…),
 * 1 = indéterminée, 0 = boîte générique (contact@, info@, nom de l'entreprise…).
 */
export function mailRank(email: string | null | undefined, opts: { contactName?: string | null; companyName?: string | null } = {}): MailRank {
  const address = (email ?? "").trim().toLowerCase();
  const at = address.lastIndexOf("@");
  if (at < 1) return MAIL_UNKNOWN;
  const local = norm(address.slice(0, at)).replace(/\+.*$/, "");
  const domainLabel = norm(address.slice(at + 1)).split(".")[0] ?? "";
  const tokens = local.split(/[._-]+/).filter(Boolean);
  if (!tokens.length) return MAIL_UNKNOWN;

  // Boîte partagée : un nom de service (« contact », « info.paris »), ou le nom de l'entreprise / du domaine lui-même.
  if (GENERIC.has(local) || GENERIC.has(tokens[0]) || GENERIC.has(letters(local))) return MAIL_GENERIC;
  const company = letters(norm(opts.companyName ?? ""));
  if (letters(local) && (letters(local) === domainLabel.replace(/[^a-z]/g, "") || (company && letters(local) === company))) return MAIL_GENERIC;

  // Elle reprend le prénom ou le nom du contact (un nom de contact « Contact » n'est pas un vrai nom).
  const parts = norm(opts.contactName ?? "").split(/[\s'’-]+/).filter(Boolean);
  const real = parts.length > 0 && !(parts.length === 1 && parts[0] === "contact");
  if (real) {
    const first = parts[0];
    const last = parts.length > 1 ? parts[parts.length - 1] : "";
    const hasFirst = first.length >= 3 && local.includes(first);
    const hasLast = last.length >= 3 && local.includes(last);
    const initialLast = last.length >= 3 && (local.includes(first[0] + last) || local.includes(`${last}${first[0]}`));
    if (hasFirst || hasLast || initialLast) return MAIL_NAMED;
  }

  // Forme d'une adresse de personne : deux mots ou plus faits de lettres (jean.dupont, j.dupont, marie_durand), sans nom de service.
  const alphabetic = tokens.every((t) => /^[a-z]+$/.test(t));
  if (alphabetic && tokens.length >= 2 && tokens.length <= 3 && tokens.slice(1).every((t) => !GENERIC.has(t)) && tokens.some((t) => t.length >= 3)) return MAIL_PERSONAL;
  return MAIL_UNKNOWN;
}

/** Étiquette à afficher à côté de l'adresse (rien quand on ne sait pas). */
export function mailKindLabel(rank: MailRank): { text: string; className: string } | null {
  if (rank >= MAIL_PERSONAL) return { text: "adresse perso", className: "bg-emerald-100 text-emerald-800" };
  if (rank === MAIL_GENERIC) return { text: "adresse générique", className: "bg-slate-100 text-slate-600" };
  return null;
}
