/** Mise en forme HTML des brouillons Gmail : le message du modèle (texte) et la signature Gmail de l'utilisateur (HTML). */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Texte du message en HTML : retours à la ligne conservés, adresses web cliquables. */
export function textToHtml(text: string): string {
  const escaped = escapeHtml(text).replace(/(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g, '<a href="$1">$1</a>');
  return `<div dir="ltr">${escaped.replace(/\r?\n/g, "<br>")}</div>`;
}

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
