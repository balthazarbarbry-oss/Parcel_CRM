"use client";

import { useState, useTransition } from "react";
import type { ContactImportResult } from "@/app/actions";

const MAX_BYTES = 4 * 1024 * 1024;

/** Ajout de contacts aux fiches existantes depuis un fichier : d'abord l'aperçu (rien n'est écrit), puis l'ajout sur confirmation. */
export function ImportContactsForm({ action, buttonClass, secondaryClass }: { action: (fd: FormData) => Promise<ContactImportResult>; buttonClass: string; secondaryClass: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ContactImportResult | null>(null);
  const [pending, start] = useTransition();
  const run = (apply: boolean) =>
    start(async () => {
      if (!file) return;
      if (file.size > MAX_BYTES) return setResult({ ok: false, error: "Fichier trop lourd (4 Mo maximum) : découpe-le ou enregistre-le en CSV." });
      const fd = new FormData();
      fd.set("file", file);
      if (apply) fd.set("apply", "1");
      try {
        setResult(await action(fd));
      } catch (e) {
        setResult({ ok: false, error: e instanceof Error ? e.message : "Import impossible" });
      }
    });

  return (
    <div className="mt-3 flex flex-col gap-3" data-testid="import-contacts">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }}
          className="text-sm"
        />
        <button type="button" disabled={!file || pending} onClick={() => run(false)} className={secondaryClass}>
          {pending && !result ? "Lecture…" : "Vérifier le fichier"}
        </button>
      </div>

      {result && !result.ok && <p className="text-sm text-red-700">{result.error}</p>}
      {result?.ok && (
        <div className={`rounded-lg p-3 text-sm ${result.applied ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-800"}`}>
          <p className="font-semibold">
            {result.applied ? "C'est fait : " : "Aperçu, rien n'est encore enregistré : "}
            {result.added} contact(s) {result.applied ? "ajouté(s)" : "à ajouter"}, {result.completed} {result.applied ? "complété(s)" : "à compléter"} sur {result.companies} fiche(s)
          </p>
          <ul className="mt-1 list-disc pl-5 text-slate-600">
            {result.known > 0 && <li>{result.known} déjà sur leur fiche, avec les mêmes informations : ignoré(s)</li>}
            {result.unmatched.length > 0 && (
              <li>
                {result.unmatched.length} entreprise(s) introuvable(s) dans le CRM (nom différent) : <span className="text-slate-500">{result.unmatched.join(", ")}</span>
              </li>
            )}
            {result.ambiguous.length > 0 && (
              <li>
                {result.ambiguous.length} nom(s) porté(s) par plusieurs fiches, à faire à la main : <span className="text-slate-500">{result.ambiguous.join(", ")}</span>
              </li>
            )}
          </ul>
          {!result.applied && result.sample.length > 0 && (
            <ul className="mt-2 flex flex-col gap-0.5 text-xs text-slate-600">
              {result.sample.map((s) => (
                <li key={s}>{s}</li>
              ))}
              {result.added + result.completed > result.sample.length && <li>…</li>}
            </ul>
          )}
          {!result.applied && result.added + result.completed > 0 && (
            <button type="button" disabled={pending} onClick={() => run(true)} className={`${buttonClass} mt-3`}>
              {pending ? "Ajout en cours…" : `Ajouter ${result.added} contact(s)${result.completed ? ` et en compléter ${result.completed}` : ""}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
