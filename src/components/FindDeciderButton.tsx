"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { findCompanyDecider } from "@/app/actions";

/** Fiche A sans décideur nommé : va chercher le dirigeant dans l'annuaire des entreprises. */
export function FindDeciderButton({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="find-decider">
      <span className="flex-1">Niveau A sans décideur nommé : le mail ne part qu&apos;à une personne.</span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await findCompanyDecider(companyId).catch(() => ({ name: null }));
            setMsg(r.name ? `${r.name} ajouté aux contacts` : "Aucun dirigeant trouvé : cherche sur LinkedIn ou le site");
            router.refresh();
          })
        }
        className="rounded-md bg-brand px-3 py-1 text-xs font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60"
      >
        {pending ? "Recherche…" : "Trouver le dirigeant"}
      </button>
      {msg && <span className="w-full text-xs">{msg}</span>}
    </div>
  );
}
