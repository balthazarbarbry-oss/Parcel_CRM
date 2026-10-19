// Relais vers le CRM : la page LinkedIn ne parle jamais directement au CRM, seule l'extension connaît l'adresse et la clé.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "api") return;
  (async () => {
    const { crmUrl, token } = await chrome.storage.sync.get(["crmUrl", "token"]);
    if (!crmUrl || !token) {
      sendResponse({ ok: false, notConfigured: true, error: "Extension pas encore réglée : clique sur son icône pour coller l'adresse du CRM et ta clé." });
      return;
    }
    let base = crmUrl;
    try {
      base = new URL(crmUrl).origin; // anciens réglages avec un chemin (/gestion…) : seule l'adresse du site compte
    } catch {}
    try {
      const res = await fetch(`${base}${msg.path}`, {
        method: msg.method || "GET",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: msg.body ? JSON.stringify(msg.body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => null);
      sendResponse(data ? { ...data, status: res.status } : { ok: false, status: res.status, error: notTheCrm(base, res) });
    } catch (e) {
      sendResponse({
        ok: false,
        error:
          e && e.name === "TimeoutError"
            ? `${base} ne répond pas (15 s) : vérifie l'adresse (celle de Gestion › Extension LinkedIn).`
            : /\.vercel\.app$/.test(new URL(base).hostname)
              ? `${base} est une adresse Vercel protégée (déploiement ou prévisualisation) : colle l'adresse de production du CRM (https://crm.parcel-ia.com).`
              : `CRM injoignable à ${base} : vérifie l'adresse (celle de Gestion › Extension LinkedIn) et ta connexion.`,
      });
    }
  })();
  return true; // réponse asynchrone
});

/** Réponse qui n'est pas celle de l'API du CRM : on dit pourquoi, plutôt qu'un simple code. */
function notTheCrm(base, res) {
  if (res.status === 401 || res.status === 403)
    return `${base} demande une connexion Vercel (lien de prévisualisation protégé) : colle l'adresse de production du CRM (https://crm.parcel-ia.com).`;
  if (res.status === 404) return `Rien à ${base} : colle l'adresse affichée dans Gestion › Extension LinkedIn (juste https://…, sans /gestion).`;
  if (res.redirected) return `${base} renvoie vers une autre page : ce n'est pas l'adresse du CRM. Colle celle de Gestion › Extension LinkedIn.`;
  return `Le CRM a répondu ${res.status} : réessaie dans un instant ou vérifie son adresse.`;
}
