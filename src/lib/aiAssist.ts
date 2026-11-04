import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { aiConfigured, askClaude } from "@/lib/ai";

/** Modèle des analyses (classement des réponses, brief de fiche). */
const MODEL = "claude-opus-5-5";

export const REPLY_CATEGORIES = ["INTERESTED", "MEETING", "NOT_NOW", "NOT_INTERESTED", "WRONG_PERSON", "OUT_OF_OFFICE", "UNSUBSCRIBE", "OTHER"] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];
export const replyCategoryLabels: Record<ReplyCategory, string> = {
  INTERESTED: "intéressé",
  MEETING: "rendez-vous accepté",
  NOT_NOW: "pas maintenant",
  NOT_INTERESTED: "pas intéressé",
  WRONG_PERSON: "mauvaise personne",
  OUT_OF_OFFICE: "absent",
  UNSUBSCRIBE: "ne plus être contacté",
  OTHER: "autre",
};
/** Couleur d'une réponse dans les notifications : vert si elle avance, rouge si elle ferme la porte (même pour l'instant), gris sinon. */
export const replyTone: Record<ReplyCategory, "positive" | "negative" | "unknown"> = {
  INTERESTED: "positive",
  MEETING: "positive",
  NOT_NOW: "negative",
  NOT_INTERESTED: "negative",
  UNSUBSCRIBE: "negative",
  WRONG_PERSON: "unknown",
  OUT_OF_OFFICE: "unknown",
  OTHER: "unknown",
};
export type ReplyVerdict ={ category: ReplyCategory; returnDate: string | null; meetingAt: string | null; referralName: string | null; referralEmail: string | null; summary: string };

const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: [...REPLY_CATEGORIES] },
    returnDate: { type: ["string", "null"], description: "AAAA-MM-JJ : date de retour (absence) ou date à laquelle recontacter (pas maintenant), sinon null" },
    meetingAt: { type: ["string", "null"], description: "AAAA-MM-JJTHH:MM (heure de Paris) : date et heure du rendez-vous accepté ou fixé, si la réponse les donne, sinon null" },
    referralName: { type: ["string", "null"], description: "Personne à contacter à la place, si la réponse en indique une" },
    referralEmail: { type: ["string", "null"], description: "Son adresse mail, si elle est écrite dans la réponse" },
    summary: { type: "string", description: "Une phrase en français : ce que dit la réponse" },
  },
  required: ["category", "returnDate", "meetingAt", "referralName", "referralEmail", "summary"],
  additionalProperties: false,
};

/**
 * Classe la réponse d'un prospect à un mail de prospection (ou d'un client), pour que l'action suivante se crée seule.
 * ponytail: lit l'objet et l'extrait fourni par Gmail (début du message), pas le corps complet : à étendre si les longues réponses sont mal classées.
 * Renvoie null si l'IA n'est pas configurée ou ne répond pas (le CRM garde alors le traitement habituel).
 */
export async function classifyReply(input: { subject: string; snippet: string; contactName: string; companyName: string; client?: boolean }): Promise<ReplyVerdict | null> {
  if (!aiConfigured()) return null;
  try {
    const text = await askClaude({
      model: MODEL,
      effort: "low",
      maxTokens: 2000,
      timeoutMs: 30_000,
      schema: VERDICT_SCHEMA,
      system:
        "Classe la réponse d'un prospect B2B à un mail de prospection, ou d'un client à un mail de suivi (Parcel, vendeur IA pour boutiques en ligne). " +
        "MEETING : accepte ou confirme un rendez-vous, un call de démo ou un point d'avancement, ou en fixe un à une date précise. " +
        "INTERESTED : veut en savoir plus ou un rendez-vous, sans date convenue. NOT_NOW : intéressé plus tard (indique la date s'il en donne une). " +
        "NOT_INTERESTED : refus. WRONG_PERSON : renvoie vers quelqu'un d'autre. OUT_OF_OFFICE : absence ou congés (date de retour si donnée). " +
        "UNSUBSCRIBE : demande à ne plus être contacté. OTHER : tout le reste. Les dates relatives se calculent à partir de la date du jour.",
      prompt: [
        `Date du jour : ${format(new Date(), "yyyy-MM-dd (EEEE)", { locale: fr })}`,
        `Entreprise : ${input.companyName}${input.client ? " (déjà cliente : test, pilote ou déploiement)" : ""}`,
        `Expéditeur : ${input.contactName}`,
        `Objet : ${input.subject}`,
        `Début du message : ${input.snippet}`,
      ].join("\n"),
    });
    const v = JSON.parse(text) as ReplyVerdict;
    if (!REPLY_CATEGORIES.includes(v.category)) return null;
    if (v.returnDate && !/^\d{4}-\d{2}-\d{2}$/.test(v.returnDate)) v.returnDate = null;
    if (v.meetingAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v.meetingAt)) v.meetingAt = null;
    return v;
  } catch (e) {
    console.warn("[ia] classement de la réponse impossible", (e as Error).message);
    return null;
  }
}

/** Brief d'une fiche avant un appel ou une démo : où on en est, les interlocuteurs, ce qu'il faut creuser, l'angle à prendre. */
export async function companyBrief(data: {
  company: { name: string; sector: string | null; city: string | null; website: string | null; cms: string | null; productCount: number | null; revenue: number | null; status: string; notes: string | null; competitors: string[] };
  contacts: { name: string; role: string | null; isDecisionMaker: boolean }[];
  history: { date: Date; type: string; text: string }[];
  next: { date: Date; type: string; notes: string | null }[];
}): Promise<string> {
  const c = data.company;
  return askClaude({
    model: MODEL,
    effort: "medium",
    timeoutMs: 60_000,
    system:
      "Tu prépares le brief d'un commercial de Parcel (vendeur IA pour boutiques en ligne) juste avant un appel ou une démo. " +
      "En français, court et concret, en 4 rubriques titrées : Où on en est · Interlocuteurs · À creuser (besoins, objections, signaux) · Angle d'attaque. " +
      "Appuie-toi uniquement sur les informations fournies ; si une information manque, dis-le plutôt que de l'inventer.",
    prompt: [
      `Entreprise : ${c.name} (${[c.sector, c.city].filter(Boolean).join(", ") || "secteur inconnu"})`,
      `Statut : ${c.status}`,
      c.website && `Site : ${c.website}`,
      c.cms && `CMS : ${c.cms}`,
      c.productCount != null && `Produits en ligne : ${c.productCount}`,
      c.revenue != null && `Chiffre d'affaires : ${Math.round(c.revenue).toLocaleString("fr-FR")} €`,
      c.competitors.length > 0 && `Concurrents déjà en place : ${c.competitors.join(", ")}`,
      c.notes && `Notes de la fiche : ${c.notes}`,
      `Contacts : ${data.contacts.map((p) => `${p.name}${p.role ? ` (${p.role})` : ""}${p.isDecisionMaker ? " — décideur" : ""}`).join(" ; ") || "aucun"}`,
      `Historique (du plus récent au plus ancien) :\n${data.history.map((h) => `- ${format(h.date, "dd/MM/yyyy")} · ${h.type} : ${h.text}`).join("\n") || "aucun échange"}`,
      `Prochaines tâches :\n${data.next.map((n) => `- ${format(n.date, "dd/MM/yyyy")} · ${n.type}${n.notes ? ` : ${n.notes}` : ""}`).join("\n") || "aucune"}`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
}
