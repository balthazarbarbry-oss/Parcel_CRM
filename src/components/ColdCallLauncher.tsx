"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, useTransition, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { nextColdCall, undoProspectAction } from "@/app/actions";
import { OutcomePicker } from "@/components/OutcomePicker";
import { errorText } from "@/lib/format";
import type { UndoToken } from "@/lib/outcomes";

/** Tire le numéro suivant du secteur, lance l'appel tout de suite (lien tel:), puis affiche la fiche pendant que ça sonne. */
function useColdCallNext(sector: string) {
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
  return { launch, pending, error };
}

/**
 * Séance de cold call : un clic tire le numéro suivant du secteur et lance l'appel tout de suite (lien tel:), puis affiche la fiche pendant
 * que ça sonne. `shortcut` : la flèche → fait la même chose (hors saisie de texte), pour enchaîner sans souris.
 */
export function ColdCallLauncher({ sector, className, children, shortcut = false, testId }: { sector: string; className: string; children: React.ReactNode; shortcut?: boolean; testId?: string }) {
  const { launch, pending, error } = useColdCallNext(sector);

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

// ---------- Dernier résultat de la séance (annulable depuis la fiche suivante) ----------

const LAST_KEY = "coldcall:last";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const readLast = () => {
  try {
    return sessionStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
};
const writeLast = (value: string | null) => {
  try {
    if (value) sessionStorage.setItem(LAST_KEY, value);
    else sessionStorage.removeItem(LAST_KEY);
  } catch {
    // Stockage bloqué : pas de bandeau d'annulation, le résultat reste enregistré.
  }
  listeners.forEach((fn) => fn());
};

/**
 * Résultats d'appel de la séance : un clic sur une réponse l'enregistre, puis passe aussitôt à l'entreprise suivante (numéro composé).
 * Le résultat reste annulable depuis la fiche suivante (bandeau en haut).
 */
export function ColdCallOutcome({ sector, companyName, ...picker }: Omit<ComponentProps<typeof OutcomePicker>, "onRecorded"> & { sector: string; companyName: string }) {
  const { launch } = useColdCallNext(sector);
  return (
    <OutcomePicker
      {...picker}
      onRecorded={(r) => {
        writeLast(JSON.stringify({ text: `${companyName} — ${r.summary}`, undo: r.undo }));
        launch();
      }}
    />
  );
}

/** Bandeau du dernier résultat noté dans la séance, avec « Annuler » (tout revient comme avant). */
export function LastColdCallAction() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, readLast, () => null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!raw) return null;
  let last: { text: string; undo: UndoToken } | null = null;
  try {
    last = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!last) return null;
  const { text, undo } = last;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-emerald-50 px-4 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200" data-testid="coldcall-last">
      <span>✓ {text}</span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              await undoProspectAction(undo);
              writeLast(null);
              router.refresh();
            } catch (e) {
              setError(errorText(e, "Annulation impossible"));
            }
          })
        }
        className="font-semibold underline disabled:opacity-60"
      >
        {pending ? "Annulation…" : "Annuler"}
      </button>
      <button type="button" onClick={() => writeLast(null)} className="ml-auto text-emerald-800/70 hover:text-emerald-900" aria-label="Masquer">
        ✕
      </button>
      {error && <span className="w-full text-red-700">{error}</span>}
    </p>
  );
}
