"use client";

import { useState } from "react";
import { companyCmsLabels } from "@/lib/labels";

// Au-delà, Vercel refuse l'envoi avant même que le CRM le reçoive (limite fixée dans next.config.ts).
const MAX_BYTES = 4 * 1024 * 1024;

/** Formulaire d'import Excel / CSV : un fichier trop lourd est refusé ici, avec un message clair. */
export function ImportCompaniesForm({ action, buttonClass }: { action: (formData: FormData) => Promise<void>; buttonClass: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const file = (e.currentTarget.elements.namedItem("file") as HTMLInputElement).files?.[0];
        if (file && file.size > MAX_BYTES) {
          e.preventDefault();
          setError(`Fichier trop lourd (${(file.size / 1024 / 1024).toFixed(1)} Mo, 4 Mo maximum) : découpe-le en plusieurs fichiers ou enregistre-le en CSV, plus léger.`);
        }
      }}
      className="flex flex-col gap-2 mt-3"
    >
      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="file"
          name="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          onChange={() => setError(null)}
          className="text-sm"
        />
        <select name="cms" defaultValue="" className="rounded-md border border-black/10 bg-white px-2 py-1.5 text-sm" aria-label="Plateforme de toutes les fiches">
          <option value="">Plateforme : détectée sur le site</option>
          {Object.entries(companyCmsLabels).map(([v, l]) => (
            <option key={v} value={v}>Toutes en {l}</option>
          ))}
        </select>
        <button className={buttonClass}>Importer</button>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700" title="Lit les colonnes « visites », « produits », « prix moyen » ou « classement » du fichier">
        <input type="checkbox" name="skipSmall" defaultChecked />
        Ne pas importer les petites boutiques (moins de 5 000 visites par mois ou tout petit catalogue : niveau C)
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </form>
  );
}
