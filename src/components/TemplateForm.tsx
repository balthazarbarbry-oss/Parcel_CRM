"use client";

import { useState, type ReactNode } from "react";
import { fillTemplateNodes, type TemplateVars } from "@/lib/templateVars";

const input = "border border-slate-300 rounded-md px-3 py-2 text-sm";

/** Création d'un modèle depuis Gestion, avec l'aperçu en direct : le message rempli avec une fiche d'exemple (les crochets sans valeur restent en orange). */
export function TemplateForm({
  action,
  channel,
  volet,
  placeholder,
  sample,
  help,
}: {
  action: (formData: FormData) => void | Promise<void>;
  channel: "CALL" | "EMAIL" | "LINKEDIN";
  volet: string;
  placeholder: string;
  sample: TemplateVars;
  help: ReactNode;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  return (
    <form action={action} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-4">
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="volet" value={volet} />
      <input name="name" required placeholder="Nom du modèle (ex : Premier contact)" className={input} />
      {channel === "EMAIL" && <input name="subject" required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Objet" className={input} />}
      <textarea name="body" required rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder={placeholder} className={input} />
      {help}
      {(body.trim() || subject.trim()) && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" aria-live="polite">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Aperçu avec une fiche d&apos;exemple (Léa Martin, Maison Lumière)</p>
          {channel === "EMAIL" && subject.trim() && <p className="mb-1 font-semibold">{fillTemplateNodes(subject, sample)}</p>}
          <p className="whitespace-pre-wrap leading-relaxed text-slate-800">{fillTemplateNodes(body, sample)}</p>
        </div>
      )}
      <button className="self-start rounded-lg bg-blue-950 text-white shadow-sm text-sm px-4 py-2 hover:bg-blue-900">Enregistrer le modèle</button>
    </form>
  );
}
