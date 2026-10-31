"use client";

import { Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

type State = "idle" | "saving" | "saved" | "failed";

const LABELS: Record<Exclude<State, "idle">, string> = { saving: "Enregistrement…", saved: "Enregistré", failed: "Échec : rien n'a été enregistré" };
/** Sous ce délai, l'action paraît instantanée : pas de « Enregistrement… » qui clignote. */
const SLOW_MS = 250;

/**
 * Retour de toutes les actions du CRM, sans toucher à chaque formulaire : les actions serveur passent toutes par fetch avec l'en-tête
 * `next-action`, on les observe ici. Enregistrement en cours, enregistré ou échec, et un formulaire ne part pas deux fois sur un double-clic.
 */
export function ActionStatus() {
  const [state, setState] = useState<State>("idle");

  useEffect(() => {
    const original = window.fetch;
    const locked = new Set<HTMLFormElement>();
    let running = 0;
    let slow: ReturnType<typeof setTimeout> | undefined;
    let hide: ReturnType<typeof setTimeout> | undefined;

    const settle = (next: "saved" | "failed" | null) => {
      running -= 1;
      if (running > 0 && next !== "failed") return;
      clearTimeout(slow);
      if (running === 0) locked.clear();
      setState(next ?? "idle");
      clearTimeout(hide);
      if (next) hide = setTimeout(() => setState("idle"), next === "failed" ? 6000 : 1500);
    };

    window.fetch = async (input, init) => {
      if (!init || !new Headers(init.headers).has("next-action")) return original(input, init);
      running += 1;
      clearTimeout(hide);
      clearTimeout(slow);
      slow = setTimeout(() => setState("saving"), SLOW_MS);
      try {
        const res = await original(input, init);
        // Une lecture (ouvrir un panneau) ne rafraîchit rien : ce n'est pas un enregistrement.
        const wrote = !!res.headers.get("x-action-redirect") || Number(res.headers.get("x-action-revalidated") ?? 0) > 0;
        settle(!res.ok ? "failed" : wrote ? "saved" : null);
        return res;
      } catch (e) {
        if ((e as Error).name !== "AbortError") settle("failed");
        else settle(null);
        throw e;
      }
    };

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (form.dataset.noLock !== undefined) return;
      if (locked.has(form)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      locked.add(form);
      // Formulaire sans action serveur : rien ne le débloquerait.
      setTimeout(() => running === 0 && locked.delete(form), 400);
    };
    document.addEventListener("submit", onSubmit, true);

    return () => {
      window.fetch = original;
      document.removeEventListener("submit", onSubmit, true);
      clearTimeout(slow);
      clearTimeout(hide);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed left-1/2 top-4 z-[55] -translate-x-1/2 max-md:bottom-[calc(var(--rail-space)+12px)] max-md:top-auto">
      {state !== "idle" && (
        <span
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg ${state === "failed" ? "bg-red-600 text-white" : "bg-brand text-on-brand"}`}
          data-testid="action-status"
          data-state={state}
        >
          {state === "saving" && <LoaderCircle aria-hidden className="h-3.5 w-3.5 animate-spin" />}
          {state === "saved" && <Check aria-hidden className="h-3.5 w-3.5" />}
          {state === "failed" && <TriangleAlert aria-hidden className="h-3.5 w-3.5" />}
          {LABELS[state]}
        </span>
      )}
    </div>
  );
}
