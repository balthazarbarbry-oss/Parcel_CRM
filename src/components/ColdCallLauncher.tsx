"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { nextColdCall } from "@/app/actions";
import { errorText } from "@/lib/format";

/**
 * Séance de cold call : un clic tire le numéro suivant du secteur et lance l'appel tout de suite (lien tel:), puis affiche la fiche pendant
 * que ça sonne. `shortcut` : la flèche → fait la même chose (hors saisie de texte), pour enchaîner sans souris.
 */
export function ColdCallLauncher({ sector, className, children, shortcut = false, testId }: { sector: string; className: string; children: React.ReactNode; shortcut?: boolean; testId?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const launch = useCallback(() => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = await nextColdCall(sector);
        if (r.tel) window.location.assign(`tel:${r.tel}`);
        router.push(r.url);
      } catch (e) {
        setError(errorText(e, "Impossible de tirer un numéro, réessaie"));
      }
    });
  }, [pending, sector, router]);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "ArrowRight" || e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      launch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut, launch]);

  return (
    <>
      <button type="button" onClick={launch} disabled={pending} aria-busy={pending} className={className} data-testid={testId}>
        {pending ? "Numéro en cours de tirage…" : children}
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </>
  );
}
