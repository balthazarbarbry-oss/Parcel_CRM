// Faux serveur Gmail + Google OAuth pour tester les brouillons et la détection des réponses SANS jamais toucher un vrai compte.
// Le CRM de test (scripts/dev-test.sh) pointe dessus via GMAIL_API_BASE et GOOGLE_TOKEN_URL.
//   node scripts/fake-gmail.mjs            démarre le serveur (port 54330)
// Les tests pilotent la boîte fictive via /__control/* (voir les fonctions exportées).
import http from "node:http";

export const FAKE_GMAIL_PORT = 54330;

export function createFakeGmail() {
  let seq = 1;
  const run = Date.now().toString(36); // ids uniques d'un lancement à l'autre (le CRM retient les messages déjà traités)
  const SIGNATURE =
    '<div dir="ltr"><table><tbody><tr><td><img src="https://ci3.googleusercontent.com/mail-sig/FAKE" width="120" alt="Parcel"></td>' +
    '<td style="border-left:1px solid #333;padding-left:12px"><b style="font-size:18px">Balthazar Barbry</b><br><b>Co-fondateur</b><br>3 rue Lulli, 75002 Paris<br>' +
    '<a href="https://www.linkedin.com/in/balthazar">LinkedIn</a><br><a href="https://parcel.com">Parcel.com</a></td></tr></tbody></table></div>';
  const state = { messages: new Map(), drafts: new Map(), sent: [], storage: new Map(), storageTokens: new Map(), uploads: 0, events: [], ai: [], account: "balthazar@example.test", signature: SIGNATURE, feeds: {} };
  // Agendas du compte Google (liste des agendas) : le principal, et un agenda « Parcel-ia » qui regroupe d'autres agendas.
  const CALENDARS = [
    { id: "balthazar@example.test", summary: "balthazar@example.test", primary: true, accessRole: "owner" },
    { id: "parcel-ia@group.calendar.google.com", summary: "Parcel-ia", accessRole: "owner" },
    { id: "fr.french#holiday@group.v.calendar.google.com", summary: "Jours fériés en France", accessRole: "reader" },
  ];
  const reset = () => {
    state.messages.clear();
    state.drafts.clear();
    state.sent.length = 0;
    state.events.length = 0;
    state.feeds = {};
    state.ai.length = 0;
    state.signature = SIGNATURE;
    state.signatureFail = false;
    state.signatureOnAlias = false;
    seq = 1;
  };
  const headerList = (h) => Object.entries(h).map(([name, value]) => ({ name, value }));
  const decodeRaw = (raw) => Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const parseRaw = (text) => {
    const [head, ...rest] = text.split("\r\n\r\n");
    const headers = {};
    for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
      const i = line.indexOf(":");
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    const content = rest.join("\r\n\r\n");
    const b64 = (v) => Buffer.from(v.replace(/\r\n/g, ""), "base64").toString("utf8");
    // Brouillon en plusieurs parties (texte + HTML, image de signature intégrée, pièces jointes) : lues à tous les niveaux.
    const out = { headers, body: "", html: "", files: [] };
    const walk = (partHeaders, partContent) => {
      const type = (partHeaders["content-type"] ?? "text/plain").split(";")[0].trim().toLowerCase();
      const boundary = partHeaders["content-type"]?.match(/boundary="?([^";]+)"?/)?.[1];
      if (type.startsWith("multipart/") && boundary) {
        for (const part of partContent.split(`--${boundary}`)) {
          const [pHead, ...pRest] = part.replace(/^\r\n/, "").split("\r\n\r\n");
          if (!pRest.length) continue;
          const h = {};
          for (const line of pHead.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
            const i = line.indexOf(":");
            if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
          }
          walk(h, pRest.join("\r\n\r\n").replace(/\r\n$/, ""));
        }
        return;
      }
      const disposition = partHeaders["content-disposition"] ?? "";
      if (type === "text/plain" && !/attachment/i.test(disposition)) out.body = b64(partContent);
      else if (type === "text/html" && !/attachment/i.test(disposition)) out.html = b64(partContent);
      else {
        const raw = Buffer.from(partContent.replace(/\r\n/g, ""), "base64");
        out.files.push({
          type,
          filename: decodeWord(disposition.match(/filename="([^"]+)"/)?.[1] ?? ""),
          disposition: disposition.split(";")[0].trim(),
          cid: partHeaders["content-id"]?.replace(/[<>]/g, "") ?? null,
          size: raw.length,
          head: raw.subarray(0, 8).toString("latin1"),
        });
      }
    };
    walk(headers, content);
    return out;
  };
  const decodeWord = (v) =>
    (v ?? "").replace(/=\?UTF-8\?B\?([^?]+)\?=(\s*)/gi, (_m, b) => Buffer.from(b, "base64").toString("utf8"));

  function addMessage(m) {
    const id = m.id ?? `m${run}${String(seq++).padStart(4, "0")}`;
    const msg = {
      id,
      threadId: m.threadId ?? `t${id}`,
      labelIds: m.labelIds ?? ["INBOX"],
      internalDate: String(m.internalDate ?? Date.now()),
      snippet: m.snippet ?? "",
      headers: { "Message-ID": `<${id}@fake.test>`, ...(m.headers ?? {}) },
    };
    state.messages.set(id, msg);
    return msg;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBuf = Buffer.concat(chunks);
    const raw = rawBuf.toString("utf8");
    const json = (obj, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    const path = url.pathname;

    // Faux stockage de fichiers (API Supabase Storage) : dépôt par adresse signée depuis le navigateur, lecture, suppression.
    if (path.startsWith("/storage/v1/")) {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" };
      const send = (status, obj, headers = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...cors, ...headers });
        res.end(typeof obj === "string" || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
      };
      if (req.method === "OPTIONS") return send(204, "");
      const authed = (req.headers.authorization ?? "") === "Bearer fake-storage-key";
      if (path === "/storage/v1/bucket" && req.method === "POST") return authed ? send(200, { name: "mail-files" }) : send(401, { error: "auth" });
      const sign = path.match(/^\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/);
      if (sign && req.method === "POST") {
        if (!authed) return send(401, { error: "auth" });
        const token = `tok${seq++}`;
        state.storageTokens.set(token, `${sign[1]}/${decodeURIComponent(sign[2])}`);
        return send(200, { url: `/object/upload/sign/${sign[1]}/${sign[2]}?token=${token}` });
      }
      if (sign && req.method === "PUT") {
        const key = state.storageTokens.get(url.searchParams.get("token"));
        if (!key) return send(400, { error: "token" });
        state.storageTokens.delete(url.searchParams.get("token"));
        state.storage.set(key, { bytes: rawBuf, type: req.headers["content-type"] });
        return send(200, { Key: key });
      }
      const dl = path.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
      if (dl && req.method === "POST") return authed ? send(200, { signedURL: `/object/sign/${dl[1]}/${dl[2]}?token=dl` }) : send(401, { error: "auth" });
      if (dl && req.method === "GET") {
        const f = state.storage.get(`${dl[1]}/${decodeURIComponent(dl[2])}`);
        return f ? send(200, f.bytes, { "content-type": f.type ?? "application/octet-stream" }) : send(404, { error: "not found" });
      }
      const obj = path.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
      if (obj && req.method === "GET") {
        if (!authed) return send(401, { error: "auth" });
        const f = state.storage.get(`${obj[1]}/${decodeURIComponent(obj[2])}`);
        if (!f) return send(404, { error: "not found" });
        const range = req.headers.range?.match(/bytes=(\d+)-(\d+)/);
        if (range) {
          const [a, b] = [Number(range[1]), Math.min(Number(range[2]), f.bytes.length - 1)];
          return send(206, f.bytes.subarray(a, b + 1), { "content-type": f.type, "content-range": `bytes ${a}-${b}/${f.bytes.length}` });
        }
        return send(200, f.bytes, { "content-type": f.type });
      }
      const del = path.match(/^\/storage\/v1\/object\/([^/]+)$/);
      if (del && req.method === "DELETE") {
        for (const prefix of JSON.parse(raw || "{}").prefixes ?? []) state.storage.delete(`${del[1]}/${prefix}`);
        return send(200, []);
      }
      return send(404, { error: "route" });
    }

    // Faux Gmail, envoi des gros messages (« upload » en plusieurs parties : métadonnées JSON puis message brut).
    if (path.startsWith("/upload/gmail/v1/users/me/") && req.method === "POST") {
      const boundary = req.headers["content-type"]?.match(/boundary=([^;]+)/)?.[1];
      const parts = raw.split(`--${boundary}`).filter((x) => x.trim() && x.trim() !== "--");
      const meta = JSON.parse(parts[0].split("\r\n\r\n").slice(1).join("\r\n\r\n").trim() || "{}");
      const message = parts[1].split("\r\n\r\n").slice(1).join("\r\n\r\n").replace(/\r\n$/, "");
      const { headers, body, html, files } = parseRaw(message);
      state.uploads += 1;
      const threadId = meta.threadId ?? meta.message?.threadId;
      const isDraft = path.endsWith("/drafts");
      const msg = addMessage({ labelIds: [isDraft ? "DRAFT" : "SENT"], threadId, headers: { To: headers.to, Subject: decodeWord(headers.subject) }, snippet: body.slice(0, 100) });
      const decoded = { headers: { ...headers, subject: decodeWord(headers.subject) }, body, html, files, size: Buffer.byteLength(message) };
      if (isDraft) {
        const id = `d${run}${String(seq++).padStart(4, "0")}`;
        state.drafts.set(id, { id, message: { id: msg.id, threadId: msg.threadId }, decoded });
        return json({ id, message: { id: msg.id, threadId: msg.threadId } });
      }
      state.sent.push({ id: msg.id, threadId: msg.threadId, decoded, upload: true });
      return json({ id: msg.id, threadId: msg.threadId, labelIds: ["SENT"] });
    }

    // Faux Google Agenda : liste des agendas, et événements d'un autre agenda que le principal (posés par /__control/calendar-feed).
    if (path === "/calendar/users/me/calendarList") return json({ items: CALENDARS });
    if (path.startsWith("/calendar/calendars/") && path.endsWith("/events") && req.method === "GET") {
      const calendarId = decodeURIComponent(path.slice("/calendar/calendars/".length, -"/events".length));
      return json({ items: state.feeds[calendarId] ?? [] });
    }

    // Faux Google Agenda (GOOGLE_API_BASE) : crée / modifie / supprime des événements et garde ce qui a été demandé (invités, envoi des invitations).
    if (path.startsWith("/calendar/events")) {
      const id = path.slice("/calendar/events".length).replace(/^\//, "");
      // Visio demandée (conferenceData) : un faux lien Meet, au format de Google.
      const withMeet = (ev) => (ev.conferenceData ? { ...ev, hangoutLink: `https://meet.google.com/fake-${ev.id}`, conferenceData: { entryPoints: [{ entryPointType: "video", uri: `https://meet.google.com/fake-${ev.id}` }] } } : ev);
      if (req.method === "POST") {
        const body = raw ? JSON.parse(raw) : {};
        const ev = { id: `ev${run}${state.events.length + 1}`, ...body, sendUpdates: url.searchParams.get("sendUpdates"), status: "confirmed" };
        state.events.push(ev);
        return json(withMeet({ ...ev, conferenceData: ev.conferenceData ?? {} }));
      }
      if (req.method === "PATCH" && id) {
        const ev = state.events.find((e) => e.id === id);
        if (!ev) return json({ error: { message: "Not Found" } }, 404);
        Object.assign(ev, raw ? JSON.parse(raw) : {}, url.searchParams.get("sendUpdates") ? { sendUpdates: url.searchParams.get("sendUpdates") } : {});
        // Comme le vrai Google : la visio ajoutée à un événement est souvent encore « en attente » dans la réponse, prête à la relecture.
        return json(ev.conferenceData ? { ...ev, conferenceData: { createRequest: { status: { statusCode: "pending" } } } } : ev);
      }
      if (req.method === "GET" && id) {
        const ev = state.events.find((e) => e.id === id);
        return ev ? json(withMeet(ev)) : json({ error: { message: "Not Found" } }, 404);
      }
      if (req.method === "GET") return json({ items: [] });
      if (req.method === "DELETE") {
        res.writeHead(204);
        return res.end();
      }
      return json({ id });
    }

    // Faux Claude (API Anthropic) : renvoie un mail construit d'après la demande, et garde la demande pour les vérifications.
    if (path === "/anthropic/v1/messages" && req.method === "POST") {
      const body = raw ? JSON.parse(raw) : {};
      const prompt = String(body.messages?.[0]?.content ?? "");
      state.ai.push({ model: body.model, system: body.system, prompt, key: req.headers["x-api-key"], output_config: body.output_config, fallbacks: body.fallbacks });
      const reply = (text) => json({ id: "msg_fake", type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" });
      // Classement d'une réponse de prospect : décidé par des mots-clés, pour des tests prévisibles.
      if (/Classe la réponse/.test(String(body.system))) {
        const msg = prompt.match(/Début du message : (.*)/)?.[1] ?? "";
        const date = msg.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
        const email = msg.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? null;
        const meetingAt = msg.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/)?.[1] ?? null;
        const category = /\bok pour\b|c'est noté pour/i.test(msg) ? "MEETING" : /absent|congés/i.test(msg) ? "OUT_OF_OFFICE" : /ne plus (me )?contacter|désinscri/i.test(msg) ? "UNSUBSCRIBE" : /pas intéressé/i.test(msg) ? "NOT_INTERESTED"
          : /voyez plutôt|contactez plutôt/i.test(msg) ? "WRONG_PERSON" : /plus tard|pas le moment|recontactez/i.test(msg) ? "NOT_NOW" : "INTERESTED";
        const referralName = category === "WRONG_PERSON" ? (msg.match(/plutôt ([A-ZÉ][\wé]+ [A-ZÉ][\wé]+)/)?.[1] ?? null) : null;
        return reply(JSON.stringify({ category, returnDate: meetingAt ? null : date, meetingAt, referralName, referralEmail: category === "WRONG_PERSON" ? email : null, summary: `Résumé : ${msg.slice(0, 60)}` }));
      }
      // Personnalisation des mails (lib/pitchVars) : champs prévisibles, tirés du nom de l'entreprise.
      if (/personnalisation d'un mail/.test(String(body.system))) {
        const name = prompt.match(/Entreprise : ([^\n]+)/)?.[1]?.trim() ?? "?";
        return reply(JSON.stringify({ univers: `l'univers de ${name}`, categorie: "les chaussures de trail", casUsage: "le choix d'une chaussure selon le terrain", questionClient: "Je débute le trail, quelle chaussure pour des sentiers caillouteux ?", typeProduits: "chaussures et sacs", produit: "chaussure de trail", besoin: "une paire pour un premier trail", produitA: "", produitB: "" }));
      }
      // Résumé « À recontacter » (actions.ts, summarizeForRecontact) : reprend l'entreprise et compte les échanges reçus.
      if (/« À recontacter »/.test(String(body.system))) {
        const name = prompt.match(/Entreprise : ([^\n]+)/)?.[1]?.trim() ?? "?";
        return reply(`Résumé de ${name} : ${prompt.split("\n").filter((l) => l.startsWith("- ")).length} échange(s), intéressé mais pas le moment.`);
      }
      if (/brief/i.test(String(body.system))) {
        const name = prompt.match(/Entreprise : ([^\n(]+)/)?.[1]?.trim() ?? "?";
        return reply(`Brief de ${name}\n- Où en est-on : premier échange à faire\n- À creuser : leur catalogue`);
      }
      const company = prompt.match(/Entreprise : ([^\n(]+)/)?.[1]?.trim() ?? "votre boutique";
      const who = prompt.match(/Destinataire : ([^\s,]+)/)?.[1] ?? "";
      const relance = /Type de mail : relance/.test(prompt);
      const consigne = prompt.match(/Consignes particulières : ([^\n]+)/)?.[1];
      const site = /Extrait de la page d'accueil du site/.test(prompt) ? " J'ai vu votre catalogue en ligne." : "";
      const text = JSON.stringify({
        subject: relance ? `Re : ${company}` : `Une idée pour ${company}`,
        body: `Bonjour ${who},\n\n${relance ? "Je me permets de revenir vers vous." : `Je découvre ${company}.${site}`}${consigne ? ` (${consigne})` : ""}\n\nAuriez-vous 15 minutes cette semaine ?`,
      });
      return json({ id: "msg_fake", type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" });
    }

    if (path === "/token") return json({ access_token: "fake-access-token", expires_in: 3600, token_type: "Bearer", scope: "fake" });

    if (path.startsWith("/__control/")) {
      const body = raw ? JSON.parse(raw) : {};
      if (path === "/__control/reset") {
        reset();
        return json({ ok: true });
      }
      if (path === "/__control/messages" && req.method === "POST") return json(addMessage(body));
      if (path === "/__control/send-draft") {
        // Simule l'envoi du brouillon par l'utilisateur dans Gmail : il devient un message « envoyé ».
        const draft = state.drafts.get(body.draftId ?? [...state.drafts.keys()].pop());
        if (!draft) return json({ error: "brouillon introuvable" }, 404);
        const msg = state.messages.get(draft.message.id);
        msg.labelIds = ["SENT"];
        msg.internalDate = String(Date.now());
        state.drafts.delete(draft.id);
        return json(msg);
      }
      if (path === "/__control/signature") {
        state.signature = body.default ? SIGNATURE : (body.html ?? "");
        state.signatureFail = Boolean(body.fail);
        // Signature portée par une autre adresse (alias) que celle du compte connecté, qui n'en a pas.
        state.signatureOnAlias = Boolean(body.alias);
        return json({ ok: true });
      }
      if (path === "/__control/ai") return json(state.ai);
      if (path === "/__control/calendar-events") return json(state.events);
      if (path === "/__control/calendar-feed" && req.method === "POST") {
        state.feeds[body.calendarId] = body.items ?? [];
        return json({ ok: true });
      }
      if (path === "/__control/drafts") return json([...state.drafts.values()]);
      if (path === "/__control/sent") return json(state.sent);
      if (path === "/__control/storage") return json({ files: [...state.storage].map(([k, f]) => ({ key: k, size: f.bytes.length })), uploads: state.uploads });
      if (path === "/__control/state") return json({ messages: [...state.messages.values()], drafts: [...state.drafts.values()] });
      return json({ error: "inconnu" }, 404);
    }

    if (!req.headers.authorization?.startsWith("Bearer ")) return json({ error: { code: 401, message: "Invalid Credentials", errors: [{ reason: "authError" }] } }, 401);

    if (path === "/gmail/v1/users/me/profile") return json({ emailAddress: state.account });

    // Signature configurée dans Gmail (Paramètres › Signature) : HTML avec image hébergée, comme chez Google.
    if (path === "/gmail/v1/users/me/settings/sendAs" && state.signatureFail) {
      return json({ error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } }, 403);
    }
    if (path === "/gmail/v1/users/me/settings/sendAs" && state.signatureOnAlias) {
      return json({
        sendAs: [
          { sendAsEmail: state.account, displayName: "Balthazar Barbry", isPrimary: true, isDefault: true, signature: "" },
          { sendAsEmail: "contact@example.test", displayName: "Parcel", signature: state.signature },
        ],
      });
    }
    if (path === "/gmail/v1/users/me/settings/sendAs") {
      return json({ sendAs: [{ sendAsEmail: state.account, displayName: "Balthazar Barbry", isPrimary: true, isDefault: true, ...(state.signature ? { signature: state.signature } : {}) }] });
    }

    if (path === "/gmail/v1/users/me/drafts" && req.method === "POST") {
      const { message } = JSON.parse(raw);
      const { headers, body, html, files } = parseRaw(decodeRaw(message.raw));
      const id = `d${run}${String(seq++).padStart(4, "0")}`;
      const msg = addMessage({
        labelIds: ["DRAFT"],
        threadId: message.threadId,
        headers: { To: headers.to, Subject: decodeWord(headers.subject), ...(headers["in-reply-to"] ? { "In-Reply-To": headers["in-reply-to"], References: headers.references } : {}) },
        snippet: body.slice(0, 100),
      });
      const draft = { id, message: { id: msg.id, threadId: msg.threadId }, decoded: { headers: { ...headers, subject: decodeWord(headers.subject) }, body, html, files } };
      state.drafts.set(id, draft);
      return json({ id, message: draft.message });
    }

    // Envoi direct depuis le CRM : le message part tout de suite (libellé « Envoyés »), contenu gardé pour les vérifications.
    if (path === "/gmail/v1/users/me/messages/send" && req.method === "POST") {
      const message = JSON.parse(raw);
      const { headers, body, html, files } = parseRaw(decodeRaw(message.raw));
      const msg = addMessage({
        labelIds: ["SENT"],
        threadId: message.threadId,
        headers: { To: headers.to, Subject: decodeWord(headers.subject), ...(headers["in-reply-to"] ? { "In-Reply-To": headers["in-reply-to"], References: headers.references } : {}) },
        snippet: body.slice(0, 100),
      });
      state.sent.push({ id: msg.id, threadId: msg.threadId, decoded: { headers: { ...headers, subject: decodeWord(headers.subject) }, body, html, files } });
      return json({ id: msg.id, threadId: msg.threadId, labelIds: ["SENT"] });
    }

    if (path === "/gmail/v1/users/me/messages" && req.method === "GET") {
      const labels = url.searchParams.get("labelIds");
      const q = url.searchParams.get("q") ?? "";
      const after = Number(q.match(/after:(\d+)/)?.[1] ?? 0) * 1000;
      const to = q.match(/(?:^|\s)to:(\S+)/)?.[1];
      const from = q.match(/(?:^|\s)from:(\S+)/)?.[1];
      const max = Number(url.searchParams.get("maxResults") ?? 100);
      const list = [...state.messages.values()]
        .filter((m) => !labels || m.labelIds.includes(labels))
        .filter((m) => Number(m.internalDate) >= after)
        .filter((m) => !to || (m.headers.To ?? "").toLowerCase().includes(to.toLowerCase()))
        .filter((m) => !from || (m.headers.From ?? "").toLowerCase().includes(from.toLowerCase()))
        .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
        .slice(0, max);
      return json(list.length ? { messages: list.map((m) => ({ id: m.id, threadId: m.threadId })) } : { resultSizeEstimate: 0 });
    }

    const one = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)$/);
    if (one && req.method === "GET") {
      const m = state.messages.get(decodeURIComponent(one[1]));
      if (!m) return json({ error: { code: 404, message: "Not Found" } }, 404);
      const wanted = url.searchParams.getAll("metadataHeaders").map((h) => h.toLowerCase());
      const headers = Object.fromEntries(Object.entries(m.headers).filter(([k]) => !wanted.length || wanted.includes(k.toLowerCase())));
      return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds, internalDate: m.internalDate, snippet: m.snippet, payload: { headers: headerList(headers) } });
    }

    return json({ error: { code: 404, message: `Route inconnue : ${path}` } }, 404);
  });

  return { server, state, reset, addMessage };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server } = createFakeGmail();
  server.listen(FAKE_GMAIL_PORT, () => console.log(`Faux Gmail sur http://localhost:${FAKE_GMAIL_PORT}`));
}
