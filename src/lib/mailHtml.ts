/** Mise en forme HTML des brouillons Gmail : le message du modèle (texte) et la signature Gmail de l'utilisateur (HTML). */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Lien sur un texte dans un modèle : [texte du lien](https://adresse). Le texte peut contenir des variables ([Entreprise]…),
 * remplies avant la mise en forme.
 */
export const LINK_RE = /\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]+)\)/g;

const autolink = (escaped: string) => escaped.replace(/(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g, '<a href="$1">$1</a>');

/** Mise en forme dans un modèle ou un mail : **gras** et *italique* (sur une même ligne). */
const BOLD = /\*\*([^*\n]+?)\*\*/g;
const ITALIC = /(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g;
export const formatInline = (escaped: string) => escaped.replace(BOLD, "<b>$1</b>").replace(ITALIC, "$1<i>$2</i>");
/** Retire les marques de mise en forme (version texte du mail). */
export const stripFormatting = (text: string) => text.replace(BOLD, "$1").replace(ITALIC, "$1$2");

/**
 * Texte (format des modèles : liens [texte](adresse), **gras**, *italique*) en HTML. `autolinks` : les adresses web écrites telles
 * quelles deviennent cliquables (dans le mail ; pas dans l'éditeur, où elles restent du texte).
 */
export function richToHtml(text: string, autolinks = true): string {
  const plain = (t: string) => formatInline(autolinks ? autolink(escapeHtml(t)) : escapeHtml(t));
  let out = "";
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    out += plain(text.slice(last, m.index));
    out += `<a href="${escapeHtml(m[2])}">${formatInline(escapeHtml(m[1]))}</a>`;
    last = m.index! + m[0].length;
  }
  out += plain(text.slice(last));
  return out.replace(/\r?\n/g, "<br>");
}

/** Texte du message en HTML : retours à la ligne conservés, liens sur texte, gras, italique et adresses web cliquables. */
export const textToHtml = (text: string): string => `<div dir="ltr">${richToHtml(text)}</div>`;

/**
 * Version texte (partie « texte brut » du mail, fenêtre de rédaction Gmail) : « texte : adresse ». L'adresse est entourée d'espaces :
 * collée à une parenthèse, Gmail l'incluait dans le lien (« …locale=fr) ») et la page ne s'ouvrait pas.
 */
export const linksToText = (text: string) =>
  stripFormatting(text.replace(LINK_RE, (_m, label: string, url: string) => `${label} : ${url} `).replace(/ +([.,;!?])/g, " $1"));

/** Signature en texte brut (pour la partie « texte » du mail, à côté de la partie HTML). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|tr|li|h\d|table)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "  ")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]*>/g, "").trim();
      return text && !href.includes(text) && !/^mailto:/i.test(href) ? `${text} (${href})` : text || href;
    })
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Retire la formule de signature finale du modèle (« [Signature] » seul en dernière ligne) : quand la signature Gmail est ajoutée,
 * elle la remplace (sinon le nom apparaîtrait deux fois).
 */
export const stripTrailingSignature = (body: string) => body.replace(/\s*\n\s*\[(?:Signature|Mon nom|Mon prénom)\]\s*$/i, "").trimEnd();

/** Message complet en HTML : texte, puis la signature dans le bloc que Gmail utilise pour les siennes. */
export const htmlWithSignature = (body: string, signatureHtml: string) =>
  `${textToHtml(body)}<div><br></div><div class="gmail_signature" data-smartmail="gmail_signature">${signatureHtml}</div>`;

/** Mise en page de la signature : logo à gauche avec un trait et le texte à droite, ou logo sous le texte. */
export type SignatureLayout = "side" | "below";

/**
 * Signature en HTML pour un mail (tableau : seule mise en page fiable dans Gmail, Outlook et Apple Mail). `imageSrc` : « cid:… » dans le
 * mail, adresse de l'image pour un aperçu dans le CRM. `bigName` : la première ligne (le nom) en grand et en gras.
 */
export function signatureHtml(s: { text: string; layout: SignatureLayout; bigName: boolean; imageSrc: string | null; imageWidth: number }): string {
  const lines = s.text.trim().split(/\r?\n/);
  const [first, ...rest] = lines;
  const textHtml = s.text.trim()
    ? (s.bigName && first.trim()
        ? `<span style="font-size:18px;font-weight:bold;color:#111">${richToHtml(first.replace(/^\*\*(.*)\*\*$/, "$1"))}</span>${rest.length ? `<br>${richToHtml(rest.join("\n"))}` : ""}`
        : richToHtml(s.text.trim()))
    : "";
  const font = "font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.45;color:#222";
  const img = s.imageSrc
    ? `<img src="${escapeHtml(s.imageSrc)}" width="${s.imageWidth}" alt="" style="display:block;width:${s.imageWidth}px;max-width:100%;height:auto;border:0">`
    : "";
  if (s.layout === "side" && img && textHtml) {
    return (
      `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>` +
      `<td style="padding:0 14px 0 0;vertical-align:middle">${img}</td>` +
      `<td style="border-left:1px solid #333;padding:2px 0 2px 14px;vertical-align:middle;${font}">${textHtml}</td>` +
      `</tr></table>`
    );
  }
  return [textHtml ? `<div style="${font}">${textHtml}</div>` : "", img ? `<div style="margin-top:6px">${img}</div>` : ""].join("");
}
