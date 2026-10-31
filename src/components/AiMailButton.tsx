"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Sparkles, X } from "lucide-react";
import { sendMailFromCrm } from "@/app/actions";
import { RichEditor } from "@/components/RichEditor";
import { errorText } from "@/lib/format";

type AiMail = { subject: string; body: string; kind: "first" | "relance"; to: string; contactName: string; contactId: string; site: boolean };
type Drafted = { ok: boolean; url?: string; mode?: string; error?: string; missing?: string[]; threaded?: boolean; signature?: boolean; signatureNote?: string; warning?: string };

const QUICK = ["Plus court", "Plus direct", "Plus chaleureux", "Parle de leur catalogue", "Propose un créneau précis"];

/**
 * « Rédiger avec l'IA » : Claude propose un mail (premier contact ou relance) d'après la fiche, le site et l'historique.
 * On le relit, on le corrige ou on le régénère avec une consigne, puis on crée le brouillon Gmail (rien n'est envoyé).
 */
export function AiMailButton({
  companyId,
  contactId,
  className,
  label = "Rédiger avec l'IA",
  onDrafted,
  onSent,
}: {
  companyId: string;
  contactId?: string | null;
  className?: string;
  label?: string;
  /** Brouillon créé : texte à afficher (le cockpit propose ensuite « Mail envoyé ? »). */
  onDrafted?: (label: string, result: Drafted) => void;
  /** Mail envoyé depuis le CRM : avec ce rappel, c'est l'appelant (le cockpit) qui note le résultat ; sans, le mail est noté ici. */
  onSent?: (to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mail, setMail] = useState<AiMail | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<{ text: string; setup?: boolean } | null>(null);
  const [creating, setCreating] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const req = useRef(0);

  async function generate(extra?: string) {
    const id = ++req.current;
    setLoading(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch("/api/mail/ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId, contactId, instructions: extra ?? instructions }),
      });
      const r = (await res.json()) as ({ ok: true } & AiMail) | { ok: false; error: string; setup?: boolean };
      if (id !== req.current) return;
      if (!r.ok) {
        setError({ text: r.error, setup: r.setup });
        return;
      }
      setMail(r);
      setSubject(r.subject);
      setBody(r.body);
      setGeneration((g) => g + 1);
    } catch {
      if (id === req.current) setError({ text: "Rédaction impossible pour le moment : réessaie." });
    } finally {
      if (id === req.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !creating && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, creating]);

  async function sendNow() {
    if (!mail) return;
    setCreating(true);
    setError(null);
    try {
      const r = await sendMailFromCrm({ companyId, contactId: mail.contactId, subject, body, record: !onSent });
      if (!r.ok) throw new Error(r.error);
      setDone(`Mail envoyé à ${r.to}`);
      onSent?.(r.to);
      setOpen(false);
      setToast(`✓ Mail envoyé à ${r.to}`);
      setTimeout(() => setToast(null), 4000);
    } catch (e) {
      setError({ text: errorText(e, "Envoi impossible") });
    } finally {
      setCreating(false);
    }
  }

  async function createDraft() {
    if (!mail) return;
    const popup = window.open("about:blank", "_blank");
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/mail/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId, contactId: mail.contactId, custom: { subject, body } }),
      });
      const r = (await res.json()) as Drafted;
      if (!r.ok || !r.url) throw new Error(r.error ?? "Brouillon impossible");
      if (popup) popup.location.href = r.url;
      else window.open(r.url, "_blank");
      const text = [
        r.mode === "draft" ? (r.threaded ? "Brouillon Gmail (IA) créé dans le fil du premier mail" : "Brouillon Gmail (IA) créé") : "Mail (IA) ouvert dans Gmail",
        r.signature ? "signature Gmail ajoutée" : null,
      ]
        .filter(Boolean)
        .join(" — ");
      setDone(text);
      onDrafted?.(text, r);
      if (onDrafted) setOpen(false);
    } catch (e) {
      popup?.close();
      setError({ text: errorText(e, "Brouillon impossible") });
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      {toast && (
        <div role="status" className="fixed left-4 top-[calc(var(--header-h,4rem)+0.5rem)] z-[70] rounded-md border border-emerald-200 bg-white px-3 py-1.5 text-xs text-emerald-900 shadow-sm">
          {toast}
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (!mail && !loading) void generate("");
        }}
        className={className ?? "inline-flex items-center gap-1.5 rounded-md border border-violet-300 bg-violet-50 px-3 py-1.5 text-sm font-semibold text-violet-800 hover:bg-violet-100"}
        title="Claude rédige un mail personnalisé d'après la fiche, le site et l'historique : tu relis avant de créer le brouillon"
      >
        <Sparkles aria-hidden className="h-4 w-4" /> {label}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && !creating && setOpen(false)}>
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h2 className="flex items-center gap-2 font-semibold">
                <Sparkles aria-hidden className="h-4 w-4 text-violet-600" />
                {mail ? (mail.kind === "first" ? "Premier mail" : "Relance") : "Rédaction"} rédigé{mail?.kind === "relance" ? "e" : ""} par l&apos;IA
                {mail && <span className="text-sm font-normal text-slate-500">· pour {mail.contactName} ({mail.to})</span>}
              </h2>
              <button type="button" onClick={() => setOpen(false)} disabled={creating} aria-label="Fermer" className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col gap-3 p-5">
              {error && (
                <p className={`rounded-md border px-3 py-2 text-sm ${error.setup ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-700"}`}>{error.text}</p>
              )}
              {loading && !mail ? (
                <div className="flex flex-col gap-2 py-6" aria-live="polite">
                  <p className="text-sm text-slate-500">L&apos;IA lit la fiche, le site et l&apos;historique…</p>
                  <div className="h-3 w-3/4 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-full animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-5/6 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200" />
                </div>
              ) : mail ? (
                <>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-xs font-semibold text-slate-500">Objet</span>
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
                  </label>
                  <div className={`flex flex-col gap-1 text-sm ${loading ? "opacity-50" : ""}`}>
                    <span className="text-xs font-semibold text-slate-500">Message — écris directement dedans (ta signature Gmail est ajoutée à la fin)</span>
                    {/* Nouvel éditeur à chaque rédaction de l'IA (le texte précédent est remplacé). */}
                    <RichEditor key={generation} value={body} onChange={setBody} ariaLabel="Message rédigé par l'IA" />
                  </div>
                  {!mail.site && <p className="text-xs text-slate-500">Site de l&apos;entreprise non lu (absent ou injoignable) : mail rédigé d&apos;après la fiche seulement.</p>}
                  <div className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK.map((q) => (
                        <button key={q} type="button" disabled={loading} onClick={() => void generate(q)} className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                          {q}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void generate())}
                        placeholder="Une consigne ? (ex. « mentionne leur nouvelle collection »)"
                        className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <button type="button" disabled={loading} onClick={() => void generate()} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50">
                        {loading ? "…" : "↻ Régénérer"}
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
              {done && <p className="text-sm font-medium text-emerald-700">✓ {done}. Relis-le dans Gmail puis clique sur « Envoyer ».</p>}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
              <p className="text-xs text-slate-500">Envoi depuis ton Gmail, ou brouillon à relire dans Gmail.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setOpen(false)} disabled={creating} className="rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={createDraft}
                  disabled={!mail || loading || creating || !subject.trim() || !body.trim()}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
                >
                  Brouillon Gmail
                </button>
                <button
                  type="button"
                  onClick={sendNow}
                  disabled={!mail || loading || creating || !subject.trim() || !body.trim()}
                  className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  title="Envoyer depuis le CRM, avec ta signature Gmail"
                >
                  <Send aria-hidden className="h-4 w-4" />
                  {creating ? "Envoi…" : "Envoyer maintenant"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
