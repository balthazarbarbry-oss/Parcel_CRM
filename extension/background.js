// Relais vers le CRM : la page LinkedIn ne parle jamais directement au CRM, seule l'extension connaît l'adresse et la clé.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "api") return;
  (async () => {
    const { crmUrl, token } = await chrome.storage.sync.get(["crmUrl", "token"]);
    if (!crmUrl || !token) {
      sendResponse({ ok: false, notConfigured: true, error: "Extension pas encore réglée : clique sur son icône pour coller l'adresse du CRM et ta clé." });
      return;
    }
    try {
      const res = await fetch(`${crmUrl.replace(/\/+$/, "")}${msg.path}`, {
        method: msg.method || "GET",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: msg.body ? JSON.stringify(msg.body) : undefined,
      });
      const data = await res.json().catch(() => ({ ok: false, error: `Le CRM a répondu ${res.status}` }));
      sendResponse({ ...data, status: res.status });
    } catch {
      sendResponse({ ok: false, error: "CRM injoignable : vérifie son adresse dans les réglages de l'extension." });
    }
  })();
  return true; // réponse asynchrone
});
