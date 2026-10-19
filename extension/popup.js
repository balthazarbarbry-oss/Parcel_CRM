const $ = (id) => document.getElementById(id);

chrome.storage.sync.get(["crmUrl", "token"]).then(({ crmUrl, token }) => {
  if (crmUrl) $("crmUrl").value = crmUrl;
  if (token) $("token").value = token;
});

$("save").addEventListener("click", async () => {
  // Seule l'adresse du site compte : « https://crm.exemple.com/gestion#extension » devient « https://crm.exemple.com ».
  const raw = $("crmUrl").value.trim();
  let crmUrl = "";
  try {
    crmUrl = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
  } catch {}
  const token = $("token").value.trim();
  const status = $("status");
  if (crmUrl) $("crmUrl").value = crmUrl;
  if (!crmUrl || !token) {
    status.className = "err";
    status.textContent = "Colle l'adresse du CRM (https://…) et ta clé.";
    return;
  }
  await chrome.storage.sync.set({ crmUrl, token });
  status.className = "muted";
  status.textContent = "Test…";
  const r = await new Promise((resolve) => chrome.runtime.sendMessage({ type: "api", path: "/api/extension/me" }, resolve));
  if (r && r.ok) {
    status.className = "ok";
    status.textContent = `✓ Connecté en tant que ${r.user.name}. Ouvre un profil LinkedIn.`;
  } else {
    status.className = "err";
    status.textContent = (r && r.error) || "Échec du test.";
  }
});
