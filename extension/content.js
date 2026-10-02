// Parcel CRM — bouton « Ajouter au CRM » sur les profils LinkedIn.
// L'extension ne lit que la page affichée, uniquement quand on clique : pas de parcours automatique, pas d'appel aux API de LinkedIn.
(() => {
  const HOST_ID = "parcel-crm-ext";
  const DECIDER = /\b(ceo|cmo|coo|cto|founder|co-?founder|fondat|cofondat|co-fondat|président|president|directeur|directrice|director|head of|vp\b|g[ée]rant|owner|dirigeant|associ[ée]|responsable e-?commerce|e-?commerce manager|dg\b|pdg)/i;

  let lastPath = "";
  let host = null;
  let root = null;

  const isProfile = () => /^\/in\/[^/]+\/?$/.test(location.pathname);
  const text = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const api = (path, method = "GET", body) => new Promise((resolve) => chrome.runtime.sendMessage({ type: "api", path, method, body }, (r) => resolve(r || { ok: false, error: "Extension indisponible : recharge la page." })));

  /**
   * Titre de l'onglet : « (3) Prénom Nom | LinkedIn », ou « Prénom Nom - Poste - Entreprise | LinkedIn ».
   * Très stable : LinkedIn change souvent sa page, rarement ce titre.
   */
  function fromTitle() {
    const raw = document.title.replace(/^\(\d+\+?\)\s*/, "").replace(/\s*[|–-]\s*LinkedIn\s*$/i, "").trim();
    const parts = raw.split(/\s+[-–]\s+/).map((p) => p.trim()).filter(Boolean);
    return { name: parts[0] || "", role: parts[1] || "", company: parts[2] || "" };
  }

  /** Le nom affiché sur le profil : plusieurs endroits possibles selon la version de la page, le titre de l'onglet en dernier recours. */
  function findName() {
    const candidates = [
      document.querySelector("main h1"),
      document.querySelector("h1.text-heading-xlarge"),
      document.querySelector('[data-anonymize="person-name"]'),
      document.querySelector("h1"),
    ];
    for (const el of candidates) {
      const t = text(el);
      if (t && t.length <= 80 && !/linkedin/i.test(t)) return { name: t, el };
    }
    const og = document.querySelector('meta[property="og:title"]')?.getAttribute("content") || "";
    const ogName = og.replace(/\s*[|–-]\s*LinkedIn.*$/i, "").split(/\s+[-–]\s+/)[0].trim();
    if (ogName) return { name: ogName, el: null };
    return { name: fromTitle().name, el: null };
  }

  /** Ce que la page affiche : nom, poste, entreprise actuelle (et sa page LinkedIn). Tout reste modifiable dans le panneau. */
  function scrape() {
    const main = document.querySelector("main") || document.body;
    const found = findName();
    const h1 = found.el;
    const top = (h1 && (h1.closest("section") || h1.parentElement?.parentElement?.parentElement)) || main;
    const name = found.name;
    const title = fromTitle();
    const headline = text(top.querySelector(".text-body-medium")) || text(main.querySelector(".text-body-medium")) || [title.role, title.company].filter(Boolean).join(" chez ");

    let companyName = "";
    let companyUrl = "";
    let role = "";

    // 1er poste de la section Expérience : intitulé, puis « Entreprise · type de contrat ».
    const expAnchor = document.getElementById("experience");
    const expSection = expAnchor ? expAnchor.closest("section") : null;
    const firstItem = expSection ? expSection.querySelector("li") : null;
    if (firstItem) {
      const spans = [...firstItem.querySelectorAll('span[aria-hidden="true"]')].map(text).filter(Boolean);
      const link = firstItem.querySelector('a[href*="/company/"]');
      if (link) companyUrl = link.href;
      if (spans.length >= 2) {
        // Plusieurs postes dans la même entreprise : le nom de l'entreprise vient en premier, puis la durée totale.
        const grouped = firstItem.querySelectorAll("li").length > 0 && /\d+\s*(an|ans|yr|yrs|mois|mos)\b/i.test(spans[1]);
        if (grouped) {
          companyName = spans[0];
          role = spans[2] || "";
        } else {
          role = spans[0];
          companyName = (spans[1] || "").split(" · ")[0];
        }
      }
    }
    // Encart du haut : « Entreprise actuelle : X » / « Current company: X ».
    const current = top.querySelector('[aria-label*="Entreprise actuelle"], [aria-label*="Current company"]');
    if (current && !companyName) {
      companyName = (current.getAttribute("aria-label") || "")
        .replace(/^.*?(Entreprise actuelle|Current company)\s*:?\s*/i, "")
        .replace(/\.\s*(Cliquez|Click).*$/i, "")
        .trim();
    }
    if (!companyUrl) {
      const link = top.querySelector('a[href*="/company/"]');
      if (link) companyUrl = link.href;
    }
    // Lien ou logo d'entreprise ailleurs sur le profil (encart du haut, expérience) : son texte ou l'attribut alt du logo.
    if (!companyName) {
      const links = [...document.querySelectorAll('main a[href*="/company/"]')];
      for (const a of links) {
        const label = text(a.querySelector('span[aria-hidden="true"]')) || a.querySelector("img[alt]")?.getAttribute("alt") || text(a);
        const clean = (label || "").replace(/^(logo|logo de|logo of)\s+/i, "").split(" · ")[0].trim();
        if (clean && clean.length <= 80) {
          companyName = clean;
          if (!companyUrl) companyUrl = a.href;
          break;
        }
      }
    }
    // À défaut : le titre « Poste chez Entreprise » / « Role at Company », puis le titre de l'onglet.
    if (!role) role = headline.split(/\s+[|•]\s+/)[0] || title.role || "";
    if (!companyName && title.company) companyName = title.company;
    if (!companyName) {
      const m = headline.match(/\s(?:chez|at|@)\s+([^|•,]+)/i);
      if (m) companyName = m[1].trim();
    }
    role = role.replace(/\s+(chez|at|@)\s+.*$/i, "").trim();

    const slug = (location.pathname.match(/^\/in\/([^/]+)/) || [])[1] || "";
    return { name, role, headline, companyName, companyUrl, profile: `https://www.linkedin.com/in/${slug}` };
  }

  // ---------- Interface (dans un Shadow DOM : les styles de LinkedIn ne s'y appliquent pas) ----------

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .fab { position: fixed; right: 20px; bottom: 84px; z-index: 2147483000; display: flex; align-items: center; gap: 8px; padding: 10px 16px;
      border: 0; border-radius: 999px; background: #0a1029; color: #fff; font-size: 14px; font-weight: 700; cursor: pointer;
      box-shadow: 0 8px 24px rgba(10,16,41,.35); transition: transform .15s; }
    .fab:hover { transform: translateY(-2px); background: #172554; }
    .panel { position: fixed; right: 20px; bottom: 84px; z-index: 2147483001; width: 360px; max-height: calc(100vh - 120px); overflow: auto;
      background: #fff; color: #0f172a; border-radius: 14px; box-shadow: 0 16px 48px rgba(0,0,0,.28); font-size: 13px; }
    .head { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; background: #0a1029; color: #fff; border-radius: 14px 14px 0 0; }
    .head b { font-size: 14px; }
    .x { background: none; border: 0; color: #c7d2fe; font-size: 18px; cursor: pointer; line-height: 1; }
    .body { padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    label { display: flex; flex-direction: column; gap: 4px; font-weight: 600; color: #334155; font-size: 12px; }
    input[type=text], input[type=email] { width: 100%; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; color: #0f172a; }
    .row { display: flex; gap: 8px; }
    .row > * { flex: 1; }
    .check { flex-direction: row; align-items: center; gap: 8px; font-weight: 600; }
    .opts { display: flex; flex-direction: column; gap: 6px; }
    .opt { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1.5px solid #e2e8f0; border-radius: 10px; cursor: pointer; font-weight: 500; color: #0f172a; }
    .opt.on { border-color: #1e3a8a; background: #eff6ff; }
    .opt input { margin: 2px 0 0; flex: none; }
    .opt small { display: block; color: #64748b; font-weight: 400; }
    .tag { display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 999px; background: #dcfce7; color: #166534; font-size: 11px; font-weight: 700; }
    .btn { width: 100%; padding: 10px; border: 0; border-radius: 10px; background: #0a1029; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; }
    .btn:disabled { opacity: .6; cursor: default; }
    .btn.green { background: #059669; }
    .link { color: #1e40af; font-weight: 700; text-decoration: none; }
    .muted { color: #64748b; font-size: 12px; }
    .ok { padding: 10px; border-radius: 10px; background: #ecfdf5; color: #065f46; font-weight: 600; }
    .warn { padding: 10px; border-radius: 10px; background: #fffbeb; color: #92400e; }
    .err { padding: 10px; border-radius: 10px; background: #fef2f2; color: #991b1b; }
    .more { background: none; border: 0; color: #1e40af; font-weight: 600; cursor: pointer; padding: 0; text-align: left; font-size: 12px; }
  `;

  function mount() {
    if (host) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: "open" });
    showFab();
  }

  function unmount() {
    host?.remove();
    host = null;
    root = null;
  }

  function render(html) {
    root.innerHTML = `<style>${CSS}</style>${html}`;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function showFab() {
    render(`<button class="fab" title="Ajouter ce profil à Parcel CRM">＋ Ajouter au CRM</button>`);
    root.querySelector(".fab").addEventListener("click", openPanel);
  }

  function panel(inner) {
    render(`<div class="panel" role="dialog" aria-label="Parcel CRM"><div class="head"><b>Parcel CRM</b><button class="x" aria-label="Fermer">×</button></div><div class="body">${inner}</div></div>`);
    root.querySelector(".x").addEventListener("click", showFab);
  }

  async function openPanel() {
    panel(`<p class="muted">Lecture du profil…</p>`);
    // La page de LinkedIn se construit en plusieurs fois : on laisse quelques secondes au nom pour apparaître.
    let data = scrape();
    for (let i = 0; i < 8 && !data.name; i++) {
      await new Promise((r) => setTimeout(r, 400));
      data = scrape();
    }
    panel(`<p class="muted">Recherche dans le CRM…</p>`);
    const q = new URLSearchParams({ profile: data.profile, company: data.companyName, companyUrl: data.companyUrl });
    const r = await api(`/api/extension/lookup?${q}`);
    if (!r.ok) {
      panel(`<div class="err">${esc(r.error || "Erreur")}</div>`);
      return;
    }
    if (r.existing) {
      const base = await crmBase();
      panel(`
        <div class="ok">✓ ${esc(r.existing.name)} est déjà dans le CRM (${esc(r.existing.companyName)}).</div>
        <a class="link" target="_blank" rel="noopener" href="${esc(base)}/companies/${esc(r.existing.companyId)}">Ouvrir la fiche →</a>`);
      return;
    }
    form(data, r.matches || []);
  }

  async function crmBase() {
    const { crmUrl } = await chrome.storage.sync.get(["crmUrl"]);
    return (crmUrl || "").replace(/\/+$/, "");
  }

  function form(data, matches) {
    const missing = !data.name;
    const preselect = matches.find((m) => m.sameLinkedin) || matches.find((m) => m.sameName) || matches.find((m) => m.best) || null;
    const optionHtml = (list, chosen) =>
      list
        .map(
          (m) => `<label class="opt${chosen && chosen.id === m.id ? " on" : ""}"><input type="radio" name="co" value="${esc(m.id)}" ${chosen && chosen.id === m.id ? "checked" : ""}>
          <span>${esc(m.name)}${m.sameLinkedin ? '<span class="tag">même page LinkedIn</span>' : m.sameName ? '<span class="tag">même nom</span>' : ""}<small>${esc([m.city, m.status, `${m.contacts} contact(s)`].filter(Boolean).join(" · "))}</small></span></label>`
        )
        .join("");
    const options = optionHtml(matches, preselect);
    panel(`
      ${missing ? '<div class="warn">Je n\'ai pas pu lire le nom sur cette page : complète-le avant d\'ajouter.</div>' : ""}
      <label>Nom<input type="text" name="name" value="${esc(data.name)}" placeholder="Prénom Nom"></label>
      <label>Poste<input type="text" name="role" value="${esc(data.role)}"></label>
      <label class="check"><input type="checkbox" name="dm" ${DECIDER.test(data.role || data.headline) ? "checked" : ""}> Décideur</label>
      <button class="more" type="button">+ Email / téléphone</button>
      <div class="row extra" style="display:none"><label>Email<input type="email" name="email"></label><label>Téléphone<input type="text" name="phone"></label></div>
      <div>
        <p style="margin:0 0 4px;font-weight:700;color:#334155;font-size:12px">Entreprise</p>
        <p class="muted" style="margin:0 0 6px">${data.companyName ? `Lue sur le profil : <b>${esc(data.companyName)}</b>` : "Pas d'entreprise lue sur le profil : cherche-la ci-dessous."}</p>
        <input type="text" name="search" placeholder="🔎 Chercher dans le CRM…" style="margin-bottom:6px">
        <div class="opts">
          <div class="found">${options || (data.companyName ? '<p class="muted" style="margin:0">Aucune fiche du CRM ne correspond.</p>' : "")}</div>
          <label class="opt${preselect ? "" : " on"}"><input type="radio" name="co" value="__new" ${preselect ? "" : "checked"}>
            <span>Nouvelle entreprise<small>Créée non classée : elle passera par Tri</small></span></label>
          <input type="text" name="newName" placeholder="Nom de l'entreprise" value="${esc(data.companyName)}" ${preselect ? 'style="display:none"' : ""}>
        </div>
      </div>
      <button class="btn" type="button">Ajouter au CRM</button>
      <p class="muted">Ce que tu vois sur le profil, rien de plus. Corrige si besoin avant d'ajouter.</p>`);

    const $ = (s) => root.querySelector(s);
    $(".more").addEventListener("click", () => {
      $(".extra").style.display = "flex";
      $(".more").style.display = "none";
    });
    const bindRadios = () =>
      root.querySelectorAll('input[name="co"]').forEach((el) =>
        el.addEventListener("change", () => {
          root.querySelectorAll(".opt").forEach((o) => o.classList.toggle("on", o.querySelector("input").checked));
          $('input[name="newName"]').style.display = el.value === "__new" ? "block" : "none";
        })
      );
    bindRadios();
    // Recherche dans le CRM : pour retrouver la bonne fiche quand le nom sur LinkedIn diffère de celui du CRM.
    let searchTimer = null;
    $('input[name="search"]').addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      const q = e.target.value.trim();
      searchTimer = setTimeout(async () => {
        if (q.length < 2) return;
        const r = await api(`/api/extension/lookup?${new URLSearchParams({ company: q })}`);
        const list = (r && r.matches) || [];
        const first = list[0] || null;
        $(".found").innerHTML = list.length ? optionHtml(list, first) : '<p class="muted" style="margin:0">Aucune fiche trouvée.</p>';
        if (first) $('input[name="newName"]').style.display = "none";
        else if (!root.querySelector('input[name="co"]:checked')) root.querySelector('input[value="__new"]').checked = true;
        root.querySelectorAll(".opt").forEach((o) => o.classList.toggle("on", o.querySelector("input").checked));
        bindRadios();
      }, 300);
    });
    $(".btn").addEventListener("click", async () => {
      const btn = $(".btn");
      const choice = root.querySelector('input[name="co"]:checked')?.value;
      const body = {
        profile: data.profile,
        name: $('input[name="name"]').value,
        role: $('input[name="role"]').value,
        isDecisionMaker: $('input[name="dm"]').checked,
        email: $('input[name="email"]').value,
        phone: $('input[name="phone"]').value,
        ...(choice && choice !== "__new" ? { companyId: choice } : { newCompany: { name: $('input[name="newName"]').value, linkedin: data.companyUrl } }),
      };
      btn.disabled = true;
      btn.textContent = "Ajout…";
      const r = await api("/api/extension/contact", "POST", body);
      if (r.ok) {
        panel(`
          <div class="ok">✓ ${esc(body.name)} ajouté au CRM 🎉</div>
          ${r.created ? '<div class="warn">Nouvelle entreprise : pense à la classer dans Tri pour qu\'elle entre dans la prospection.</div>' : ""}
          <a class="link" target="_blank" rel="noopener" href="${esc(r.url)}">Ouvrir la fiche →</a>`);
      } else if (r.duplicate) {
        panel(`<div class="ok">✓ ${esc(r.error)}</div><a class="link" target="_blank" rel="noopener" href="${esc(r.url)}">Ouvrir la fiche →</a>`);
      } else {
        btn.disabled = false;
        btn.textContent = "Ajouter au CRM";
        const err = root.querySelector(".err") || Object.assign(document.createElement("div"), { className: "err" });
        err.textContent = r.error || "Échec de l'ajout";
        btn.before(err);
      }
    });
  }

  // LinkedIn change de page sans recharger : on suit l'adresse.
  function sync() {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    if (isProfile()) {
      unmount();
      mount();
    } else unmount();
  }
  sync();
  setInterval(sync, 800);
})();
