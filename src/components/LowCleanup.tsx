"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteLowBatch } from "@/app/actions";
import { btn } from "@/lib/ui";
import { errorText } from "@/lib/format";

/**
 * Suppression groupée des fiches « Peu » : elles vont à la corbeille (récupérables 30 jours). Traitées par lots courts, avec une progression,
 * pour que ça passe même avec des milliers de fiches. Les « Peu » en suivi client ne sont jamais touchées.
 */
export function LowCleanup({ deletable, kept }: { deletable: number; kept: number }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "confirm" | "running" | "done">("idle");
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setStep("running");
    setError(null);
    let total = 0;
    try {
      for (;;) {
        const r = await deleteLowBatch();
        total += r.deleted;
        setDone(total);
        if (r.remaining === 0 || r.deleted === 0) break;
      }
      setStep("done");
      router.refresh();
    } catch (e) {
      setError(errorText(e, "Suppression impossible"));
      setStep("idle");
      router.refresh();
    }
  }

  if (step === "done")
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
        ✓ {done.toLocaleString("fr-FR")} fiche(s) « Peu » supprimée(s). Elles sont dans la <Link href="/companies/corbeille" className="font-semibold underline">corbeille</Link> pendant 30 jours.
      </p>
    );

  return (
    <div className="flex flex-col gap-3">
      {deletable > 0 && step === "idle" && (
        <button type="button" onClick={() => setStep("confirm")} className={`${btn("danger", "md")} self-start ring-1 ring-inset ring-red-200`}>
          Supprimer les {deletable.toLocaleString("fr-FR")} fiche(s) « Peu »
        </button>
      )}
      {step === "confirm" && (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950" role="alertdialog">
          <p>
            <strong>{deletable.toLocaleString("fr-FR")} fiche(s)</strong> vont être supprimées du CRM, avec leurs contacts, leur historique et leurs tâches. Elles restent dans la corbeille 30 jours
            (restauration possible), puis disparaissent.
            {kept > 0 && ` Les ${kept.toLocaleString("fr-FR")} fiche(s) « Peu » en suivi client (démo planifiée et après) ne sont pas touchées.`}
          </p>
          <span className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={run} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">
              Oui, tout supprimer
            </button>
            <button type="button" onClick={() => setStep("idle")} className="text-sm text-slate-700 hover:underline">
              Annuler
            </button>
          </span>
        </div>
      )}
      {step === "running" && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" role="status">
          Suppression en cours… {done.toLocaleString("fr-FR")} / {deletable.toLocaleString("fr-FR")}. Laisse cette page ouverte.
        </p>
      )}
      {error && <p className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  );
}
