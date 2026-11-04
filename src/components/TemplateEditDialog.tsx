"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { saveTemplate } from "@/app/actions";
import { TEMPLATE_HELP, fillTemplateNodes, type TemplateVars } from "@/lib/templateVars";
import { RichEditor, type RichEditorHandle } from "@/components/RichEditor";
import { TemplateTargetFields } from "@/components/TemplateTargetFields";
import { errorText } from "@/lib/format";

type Channel = "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP";

const CHANNEL_NAME: Record<Channel, string> = { EMAIL: "mail", LINKEDIN: "message LinkedIn", CALL: "script d'appel", WHATSAPP: "message WhatsApp" };
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

/**
 * Éditeur de modèle (mail, message LinkedIn, script d'appel) ouvert depuis le cockpit ou la fiche.
 * Un modèle par défaut du CRM ne se modifie pas : « Personnaliser » en crée une copie à toi, qui passe alors en premier.
 */
export function TemplateEditDialog({
  template,
  channel,
  previewVars,
  onClose,
  onSaved,
}: {
  template: { id: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; sectors?: string[]; tiers?: string[]; stage?: string | null };
  channel: Channel;
  /** Fiche en cours : l'aperçu montre le modèle rempli avec ses informations. */
  previewVars?: TemplateVars;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const builtin = template.id.startsWith("builtin:");
  const [name, setName] = useState(template.name.replace(/\s*\(modèle par défaut\)\s*$/, ""));
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const richRef = useRef<RichEditorHandle>(null);
  const lastField = useRef<"subject" | "body">("body");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Insère une variable à l'endroit du curseur, dans le champ où l'on écrivait en dernier. */
  function insert(token: string) {
    const isSubject = lastField.current === "subject" && channel === "EMAIL";
    if (!isSubject && channel === "EMAIL") return richRef.current?.insertText(token);
    const el = isSubject ? subjectRef.current : bodyRef.current;
    const value = isSubject ? subject : body;
    const set = isSubject ? setSubject : setBody;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    set(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function save(form: HTMLFormElement) {
    setError(null);
    const fd = new FormData(form);
    const roles = fd.getAll("roles").map(String);
    const cms = fd.getAll("cms").map(String);
    const sectors = fd.getAll("sectors").map(String);
    const tiers = fd.getAll("tiers").map(String);
    const stage = String(fd.get("stage") ?? "") || null;
    startTransition(async () => {
      try {
        const r = await saveTemplate({ id: template.id, channel, name, subject, body, roles, cms, sectors, tiers, stage });
        onSaved(r.id);
      } catch (e) {
        setError(errorText(e, "Enregistrement impossible"));
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Modifier le modèle" className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="rounded-t-xl border-b border-blue-200 bg-blue-50 px-6 py-4">
          <h2 className="text-lg font-bold text-slate-900">{builtin ? "Personnaliser ce modèle" : "Modifier le modèle"}</h2>
          <p className="text-sm text-slate-600">
            {CHANNEL_NAME[channel]}
            {builtin && " · c'est un modèle par défaut du CRM : ta version sera enregistrée dans tes modèles et remplacera l'original."}
          </p>
        </div>
        <form
          className="flex flex-col gap-4 px-6 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget);
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Nom du modèle</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required className={field} />
          </label>
          {channel === "EMAIL" && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Objet</span>
              <input ref={subjectRef} value={subject} onChange={(e) => setSubject(e.target.value)} onFocus={() => (lastField.current = "subject")} required className={field} />
            </label>
          )}
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{channel === "CALL" ? "Script" : "Message"}</span>
            {channel === "EMAIL" ? (
              <RichEditor ref={richRef} value={body} onChange={setBody} onFocus={() => (lastField.current = "body")} minHeight="12rem" ariaLabel="Message du modèle" />
            ) : (
              <textarea ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value)} onFocus={() => (lastField.current = "body")} required rows={10} className={`${field} leading-relaxed`} />
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-slate-500">Clique sur une variable pour l&apos;insérer : elle est remplacée par les infos de la fiche.</span>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_HELP.map((v) => (
                <button key={v} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(v)} className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 hover:bg-slate-200">
                  {v}
                </button>
              ))}
            </div>
          </div>
          <TemplateTargetFields roles={template.roles} cms={template.cms} sectors={template.sectors} tiers={template.tiers} stage={template.stage} channel={channel} />
          {previewVars && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Aperçu avec cette fiche</p>
              {channel === "EMAIL" && <p className="mb-1 font-semibold">{fillTemplateNodes(subject, previewVars)}</p>}
              <p className="whitespace-pre-wrap leading-relaxed text-slate-800">{fillTemplateNodes(body, previewVars)}</p>
            </div>
          )}
          {error && <p className="text-sm font-medium text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <button disabled={pending} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
              {pending ? "Enregistrement…" : builtin ? "Enregistrer ma version" : "Enregistrer"}
            </button>
            <button type="button" onClick={onClose} className="text-sm text-slate-600 hover:underline">
              Annuler
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
