"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cleanupBatch } from "@/app/actions";
import { btn } from "@/lib/ui";
import { errorText } from "@/lib/format";

/** Met à la corbeille (30 jours) les fiches d'une règle de nettoyage, par lots courts et avec une progression : ça passe même avec des milliers de fiches. */
export function CleanupButton({ rule, count }: { rule: string; count: number }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "confirm" | "running" | "done">("idle");
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setStep("running");
    setError(null);
    let total = 0;
    try {
      let after: string | null = null;
      do {
        const r: { deleted: number; next: string | null } = await cleanupBatch(rule, after);
        total += r.deleted;
        setDone(total);
        after = r.next;
      } while (after);
      setStep("done");
      router.refresh();
    } catch (e) {
      setError(errorText(e, "Suppression impossible"));
      setStep("idle");
      router.refresh();
    }
  }

  if (count === 0 && step !== "done") return <p className="text-sm text-slate-500">Rien à supprimer.</p>;
  if (step === "done")
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
        ✓ {done.toLocaleString("fr-FR")} fiche(s) supprimée(s). Elles sont dans la <Link href="/companies/corbeille" className="font-semibold underline">corbeille</Link> pendant 30 jours.
      </p>
    );

  return (
    <div className="flex flex-col gap-3">
      {step === "idle" && (
        <button type="button" onClick={() => setStep("confirm")} className={`${btn("danger", "md")} self-start ring-1 ring-inset ring-red-200`}>
          Supprimer les {count.toLocaleString("fr-FR")} fiche(s)
        </button>
      )}
      {step === "confirm" && (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950" role="alertdialog">
          <p>
            <strong>{count.toLocaleString("fr-FR")} fiche(s)</strong> vont être supprimées du CRM, avec leurs contacts, leur historique et leurs tâches. Elles restent dans la corbeille 30 jours
            (restauration une par une), puis disparaissent.
          </p>
          <span className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={run} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">
              Oui, supprimer
            </button>
            <button type="button" onClick={() => setStep("idle")} className="text-sm text-slate-700 hover:underline">
              Annuler
            </button>
          </span>
        </div>
      )}
      {step === "running" && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" role="status">
          Suppression en cours… {done.toLocaleString("fr-FR")} / {count.toLocaleString("fr-FR")}. Laisse cette page ouverte.
        </p>
      )}
      {error && <p className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  );
}
