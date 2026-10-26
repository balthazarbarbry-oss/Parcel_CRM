"use client";

import { Pencil } from "lucide-react";
import { btn } from "@/lib/ui";
import { useState, type ReactNode } from "react";
import { CompanyFields, type CompanyFieldKey, type CompanyValues } from "@/components/CompanyFields";

/**
 * Informations de l'entreprise : verrouillées (simple affichage) tant qu'on n'a pas cliqué sur « Modifier les informations ».
 * En modification, tous les champs sont éditables ; « Enregistrer » sauvegarde et reverrouille, « Annuler » abandonne.
 */
export function CompanyInfoSection({
  initial,
  view,
  save,
  sectors,
}: {
  initial: CompanyValues;
  /** Liste des secteurs standardisés (menu déroulant). */
  sectors?: string[];
  /** Affichage verrouillé (liens, valeurs), rendu côté serveur. */
  view: ReactNode;
  save: (formData: FormData) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<CompanyValues>(initial);
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <div className="flex flex-col gap-4">
        {view}
        <div className="flex items-center gap-3 pt-3 border-t border-slate-200">
          <span className="text-xs text-slate-500 flex items-center gap-1.5">
            <span aria-hidden>🔒</span> Informations verrouillées
          </span>
          <button
            type="button"
            onClick={() => {
              setValues(initial);
              setError(null);
              setEditing(true);
            }}
            className={`${btn("secondary", "sm")} ml-auto`}
          >
            <Pencil aria-hidden className="h-4 w-4" />
            Modifier les informations
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      action={async (formData) => {
        try {
          await save(formData);
          setError(null);
          setEditing(false);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Enregistrement impossible");
        }
      }}
      className="flex flex-col gap-5"
    >
      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
        <Pencil aria-hidden className="h-3.5 w-3.5 shrink-0" /> Modification en cours : rien n&apos;est enregistré tant que tu n&apos;as pas cliqué sur « Enregistrer ».
      </p>
      <CompanyFields values={values} sectors={sectors} onChange={(k: CompanyFieldKey, v: string) => setValues((s) => ({ ...s, [k]: v }))} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button className="rounded-lg bg-brand text-on-brand text-sm font-semibold px-5 py-2 hover:bg-brand-strong transition-colors">Enregistrer</button>
        <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-slate-300 text-sm px-4 py-2 hover:bg-slate-50">
          Annuler
        </button>
      </div>
    </form>
  );
}
