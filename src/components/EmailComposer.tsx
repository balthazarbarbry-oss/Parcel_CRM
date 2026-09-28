"use client";

import { useState, useTransition } from "react";
import { sendEmailToContact } from "@/app/actions";
import { fillTemplate } from "@/lib/templateVars";

type ContactOpt = { id: string; name: string; email: string | null };
type TemplateOpt = { id: string; name: string; subject: string; body: string };

export function EmailComposer({
  companyId,
  companyName,
  contacts,
  templates,
  smtpReady,
}: {
  companyId: string;
  companyName: string;
  contacts: ContactOpt[];
  templates: TemplateOpt[];
  smtpReady: boolean;
}) {
  const [contactId, setContactId] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [followUpDays, setFollowUpDays] = useState("0");
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const contact = contacts.find((c) => c.id === contactId);
  const vars = {
    prenom: contact?.name.split(" ")[0] ?? "",
    nom: contact?.name ?? "",
    entreprise: companyName,
  };

  function pickContact(id: string) {
    setContactId(id);
    const c = contacts.find((x) => x.id === id);
    if (c?.email) setTo(c.email);
  }

  function pickTemplate(id: string) {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setSubject(fillTemplate(t.subject, vars));
    setText(fillTemplate(t.body, vars));
  }

  function submit() {
    setStatus(null);
    const formData = new FormData();
    formData.set("contactId", contactId);
    formData.set("to", to);
    formData.set("subject", subject);
    formData.set("text", text);
    formData.set("followUpDays", followUpDays);
    startTransition(async () => {
      try {
        await sendEmailToContact(companyId, formData);
        setStatus({ ok: true, message: "Email envoyé et ajouté à l'historique." });
        setSubject("");
        setText("");
      } catch {
        setStatus({ ok: false, message: "Échec de l'envoi. Vérifie la configuration SMTP et l'adresse du destinataire." });
      }
    });
  }

  const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-2"
    >
      {!smtpReady && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          SMTP non configuré : renseigne SMTP_HOST / SMTP_USER / SMTP_PASS dans <code>.env</code> pour activer l&apos;envoi.
        </p>
      )}
      {templates.length > 0 && (
        <select className={input} defaultValue="" onChange={(e) => pickTemplate(e.target.value)}>
          <option value="" disabled>
            Utiliser un modèle…
          </option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      <select className={input} value={contactId} onChange={(e) => pickContact(e.target.value)}>
        <option value="">Contact (optionnel)</option>
        {contacts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.email ? ` (${c.email})` : ""}
          </option>
        ))}
      </select>
      <input className={input} type="email" required placeholder="Destinataire" value={to} onChange={(e) => setTo(e.target.value)} />
      <input className={input} required placeholder="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} />
      <textarea className={input} required rows={6} placeholder="Message…" value={text} onChange={(e) => setText(e.target.value)} />
      <label className="flex items-center gap-2 text-xs text-slate-600">
        Créer une relance dans
        <select className="border border-black/15 rounded-md px-2 py-1" value={followUpDays} onChange={(e) => setFollowUpDays(e.target.value)}>
          <option value="0">— (aucune)</option>
          <option value="3">3 jours</option>
          <option value="7">7 jours</option>
          <option value="14">14 jours</option>
        </select>
      </label>
      <button
        type="submit"
        disabled={!smtpReady || pending}
        className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors disabled:opacity-50"
      >
        {pending ? "Envoi…" : "Envoyer"}
      </button>
      {status && (
        <p className={`text-xs ${status.ok ? "text-emerald-700" : "text-red-600"}`}>{status.message}</p>
      )}
    </form>
  );
}
