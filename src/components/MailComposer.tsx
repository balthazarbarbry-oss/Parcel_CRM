"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Eye, Pencil, Send, X } from "lucide-react";
import { htmlWithSignature, textToHtml } from "@/lib/mailHtml";
import { sendMailFromCrm } from "@/app/actions";
import { RichEditor } from "@/components/RichEditor";
import type { MailPreview } from "@/lib/mailDraft";
import type { ActionResult } from "@/lib/outcomes";
import { errorText } from "@/lib/format";

type Drafted = { ok: boolean; url?: string; mode?: string; error?: string; missing?: string[]; threaded?: boolean; signature?: boolean; signatureNote?: string; warning?: string };
export type MailRequest = { companyId: string; contactId?: string | null; templateId?: string | null; reply?: boolean; thread?: boolean };

/**
 * Fenêtre d'envoi d'un mail : d'abord l'aperçu du mail tel qu'il arrivera (expéditeur, destinataire, objet, message, signature, pièces jointes),
 * puis « Modifier » pour l'objet et le message (liens cliquables). « Envoyer maintenant » depuis
 * le CRM (Gmail de l'utilisateur, avec sa signature) ou « Brouillon Gmail » comme avant. ⌘/Ctrl + Entrée envoie.
 * `onSent` : le mail est parti (le cockpit note alors le résultat) ; `notify` : petite confirmation affichée par la fenêtre elle-même.
 */
export function MailComposer({
  request,
  onClose,
  onSent,
  onDrafted,
  record = true,
  entryId,
  notify = true,
}: {
  request: MailRequest;
  onClose: () => void;
  onSent?: (to: string, result: ActionResult | null) => void;
  onDrafted?: (label: string, result: Drafted) => void;
  record?: boolean;
  entryId?: string | null;
  notify?: boolean;
}) {
  const [preview, setPreview] = useState<Extract<MailPreview, { ok: true }> | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Relance : dans le fil du premier mail (objet « Re: … ») ou nouveau mail avec l'objet du modèle.
  const [inThread, setInThread] = useState(true);
  // Documents de Gestion › Signature & PJ : cochés d'office si « joindre automatiquement ».
  const [attach, setAttach] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  // On voit d'abord le mail tel qu'il partira ; « Modifier » ouvre l'éditeur.
  const [view, setView] = useState<"preview" | "edit">("preview");
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    fetch("/api/mail/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) })
      .then((r) => r.json() as Promise<MailPreview>)
      .then((p) => {
        if (!p.ok) return setError(p.error);
        setPreview(p);
        setSubject(p.subject);
        setBody(p.body);
        setAttach(p.attachments.filter((a) => a.auto).map((a) => a.id));
      })
      .catch(() => setError("Aperçu impossible pour le moment."));
  }, [request]);

  // Mail tel qu'il partira (mêmes règles que l'envoi) : message, puis la signature, sinon le nom de l'expéditeur.
  const mailHtml = preview ? (preview.signaturePreview ? htmlWithSignature(body, preview.signaturePreview) : textToHtml(`${body}\n\n${preview.senderName}`)) : "";
  const missing = [...new Set(`${subject}\n${body}`.match(/\[[^[\]\n]{1,40}\](?!\(https?:)/g) ?? [])];

  function close() {
    setOpen(false);
    if (!toast) onClose();
  }

  function send() {
    if (!preview || pending) return;
    setError(null);
    start(async () => {
      try {
        const r = await sendMailFromCrm({ ...request, thread: preview.threaded ? inThread : request.thread, contactId: preview.contactId, subject, body, entryId, record, attachIds: attach });
        if (!r.ok) return setError(r.error);
        onSent?.(r.to, r.result);
        if (notify) {
          setToast(`✓ Mail envoyé à ${r.to}`);
          setOpen(false);
          setTimeout(() => {
            setToast(null);
            onClose();
          }, 4000);
        } else onClose();
      } catch (e) {
        setError(errorText(e, "Envoi impossible"));
      }
    });
  }

  function draft() {
    if (pending) return;
    const popup = window.open("about:blank", "_blank");
    setError(null);
    start(async () => {
      try {
        const res = await fetch("/api/mail/draft", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...request, thread: preview?.threaded ? inThread : request.thread, contactId: preview?.contactId ?? request.contactId, custom: preview ? { subject, body } : null, attachIds: preview ? attach : undefined }),
        });
        const r = (await res.json()) as Drafted;
        if (!r.ok || !r.url) throw new Error(r.error ?? "Brouillon impossible");
        if (popup) popup.location.href = r.url;
        else window.open(r.url, "_blank");
        const label = [
          r.mode === "draft" ? (r.threaded ? "Brouillon Gmail créé dans le fil du premier mail" : "Brouillon Gmail créé, tout est pré-rempli") : "Mail ouvert dans Gmail",
          r.signature ? "signature Gmail ajoutée" : (r.signatureNote ?? null),
        ]
          .filter(Boolean)
          .join(" — ");
        onDrafted?.(label, r);
        onClose();
      } catch (e) {
        popup?.close();
        setError(errorText(e, "Brouillon impossible"));
      }
    });
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) close();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        send();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      {toast && (
        <div role="status" className="fixed left-4 top-[calc(var(--header-h,4rem)+0.5rem)] z-[70] rounded-md border border-emerald-200 bg-white px-3 py-1.5 text-xs text-emerald-900 shadow-sm">
          {toast}
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && !pending && close()}>
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h2 className="font-semibold">
                {request.reply ? "Répondre" : preview?.threaded ? "Relance (dans le fil du premier mail)" : "Nouveau mail"}
                {preview && <span className="ml-2 text-sm font-normal text-slate-500">à {preview.contactName} ({preview.to})</span>}
              </h2>
              <button type="button" onClick={close} disabled={pending} aria-label="Fermer" className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col gap-3 p-5">
              {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              {!preview && !error && <p className="py-6 text-sm text-slate-500">Préparation du mail…</p>}
              {preview && (
                <div className="flex gap-1 self-start rounded-lg bg-slate-100 p-1 text-sm" role="tablist" aria-label="Aperçu ou modification">
                  {(
                    [
                      ["preview", "Aperçu", Eye],
                      ["edit", "Modifier", Pencil],
                    ] as const
                  ).map(([key, label, Icon]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={view === key}
                      onClick={() => setView(key)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium ${view === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                    >
                      <Icon aria-hidden className="h-3.5 w-3.5" /> {label}
                    </button>
                  ))}
                </div>
              )}
              {preview && view === "preview" && (
                <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200" data-testid="mail-preview">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm">
                    <dt className="text-slate-500">De</dt>
                    <dd className="truncate text-slate-800">{preview.from}</dd>
                    <dt className="text-slate-500">À</dt>
                    <dd className="truncate text-slate-800">
                      {preview.contactName} &lt;{preview.to}&gt;
                    </dd>
                    <dt className="text-slate-500">Objet</dt>
                    <dd className="font-semibold text-slate-900">{subject || "(sans objet)"}</dd>
                  </dl>
                  <iframe
                    title="Aperçu du mail"
                    sandbox="allow-same-origin allow-popups"
                    className="h-[45dvh] w-full bg-white"
                    srcDoc={`<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:16px;font:14px/1.5 Arial,Helvetica,sans-serif;color:#222}a{color:#1a73e8}img{max-width:100%}</style></head><body>${mailHtml}</body></html>`}
                  />
                  {attach.length > 0 && (
                    <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2">
                      {preview.attachments
                        .filter((a) => attach.includes(a.id))
                        .map((a) => (
                          <span key={a.id} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700">
                            {a.filename}
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              )}
              {preview && view === "edit" && (
                <>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-xs font-semibold text-slate-500">Objet</span>
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
                  </label>
                  {preview.threaded && (
                    <label className="-mt-1 flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={inThread}
                        onChange={(e) => {
                          setInThread(e.target.checked);
                          setSubject(e.target.checked ? preview.subject : preview.templateSubject);
                        }}
                      />
                      Dans le fil du mail précédent (objet « Re: … ») — décoche pour un nouveau mail avec l&apos;objet du modèle
                    </label>
                  )}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-slate-500">Message — écris directement dedans</span>
                    <RichEditor value={body} onChange={setBody} ariaLabel="Message du mail" />
                  </div>
                </>
              )}
              {preview && (
                <>
                  {view !== "edit" ? null : preview.signatureSource === "crm" && preview.signaturePreview ? (
                    <div className="rounded-md border border-dashed border-slate-200 px-3 py-2 text-sm text-slate-700 [&_a]:text-blue-700 [&_a]:underline">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Signature ajoutée (Gestion › Signature &amp; PJ)</p>
                      <div dangerouslySetInnerHTML={{ __html: preview.signaturePreview }} />
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {preview.signatureSource === "crm"
                        ? "Ta signature du CRM est ajoutée à la fin."
                        : preview.signature
                          ? "Ta signature Gmail est ajoutée à la fin."
                          : "Ton nom est ajouté à la fin (aucune signature : crée-la dans Gestion › Signature & PJ)."}
                    </p>
                  )}
                  {preview.attachments.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-500">Pièces jointes</span>
                      {preview.attachments.map((a) => (
                        <label key={a.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={attach.includes(a.id)} onChange={(e) => setAttach(e.target.checked ? [...attach, a.id] : attach.filter((x) => x !== a.id))} />
                          <span className="font-medium">{a.filename}</span>
                          <span className="text-xs text-slate-500">({a.size >= 1_000_000 ? `${(a.size / 1_000_000).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(a.size / 1000))} Ko`})</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {missing.length > 0 && (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      À compléter avant l&apos;envoi : {missing.join(", ")}.
                    </p>
                  )}
                  {preview.sendBlocked && <p className="text-xs text-amber-800">{preview.sendBlocked}</p>}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
              <button type="button" onClick={draft} disabled={pending || (!preview && !error)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
                Brouillon Gmail
              </button>
              <button
                type="button"
                onClick={send}
                disabled={!preview || !preview.canSend || pending || missing.length > 0 || !subject.trim() || !body.trim()}
                className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                title="Envoyer depuis le CRM (⌘/Ctrl + Entrée)"
              >
                <Send aria-hidden className="h-4 w-4" />
                {pending ? "Envoi…" : "Envoyer maintenant"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
