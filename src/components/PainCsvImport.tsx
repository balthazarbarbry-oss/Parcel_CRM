"use client";

import { useRef, useState, useTransition } from "react";
import { importPainCsv } from "@/app/actions";
import { btn } from "@/lib/ui";
import { errorText } from "@/lib/format";

/** Gestion › Pain points : import d'un fichier CSV de problèmes par secteur (ajoutés à la grille, ou complétés s'ils y sont déjà). */
export function PainCsvImport() {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function upload(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    start(async () => {
      try {
        setResult({ ok: true, text: await importPainCsv(form) });
      } catch (e) {
        setResult({ ok: false, text: errorText(e, "Import impossible") });
      }
      if (input.current) input.current.value = "";
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="pain-import">
      <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="Fichier CSV de pain points" onChange={(e) => upload(e.target.files?.[0])} />
      <button type="button" disabled={pending} onClick={() => input.current?.click()} className={btn("secondary", "sm")} title="Colonnes : Secteur ; Pertinence pour Parcel ; Moment ; Problème ; Description ; Question de découverte ; Apport de Parcel ; Vigilance secteur">
        {pending ? "Import…" : "Importer un CSV"}
      </button>
      {result && <span className={`text-sm ${result.ok ? "text-emerald-700" : "text-red-700"}`}>{result.text}</span>}
    </div>
  );
}
