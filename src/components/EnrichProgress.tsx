"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Bandeau de la liste des entreprises après un import : complète les fiches en continu (SIREN via les mentions légales, Pappers ou
 * l'annuaire ; raison sociale, adresse, CA, dirigeant ; CMS et catalogue du site) tant que l'onglet est ouvert. Page fermée : la tâche
 * de nuit continue.
 */
export function EnrichProgress({ initialRemaining }: { initialRemaining: number }) {
  const router = useRouter();
  const [remaining, setRemaining] = useState(initialRemaining);
  const [done, setDone] = useState(0);
  const [error, setError] = useState(false);
  // Nombre de départ figé : le rafraîchissement de la page (nouveau nombre) ne doit pas relancer ni arrêter la boucle.
  const start = useRef(initialRemaining);

  useEffect(() => {
    let alive = true;
    (async () => {
      let left = start.current;
      while (alive && left > 0) {
        const r = (await fetch("/api/enrich", { method: "POST" }).then((x) => x.json()).catch(() => null)) as { ok: boolean; done: number; remaining: number } | null;
        if (!r?.ok) {
          setError(true);
          break;
        }
        setDone((d) => d + r.done);
        setRemaining(r.remaining);
        // Rien n'a avancé (fiches réservées par un autre onglet) : on s'arrête, la tâche de nuit finira.
        if (r.done === 0) break;
        left = r.remaining;
        router.refresh();
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  if (remaining === 0)
    return done > 0 ? (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">✓ {done} fiche(s) complétée(s) : SIREN, annuaire et site.</p>
    ) : null;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900" role="status">
      <p>
        <span className="font-semibold">Recherche des infos des fiches importées…</span> {remaining} restante(s){done ? `, ${done} complétée(s)` : ""} — SIREN (mentions
        légales, Pappers ou annuaire), raison sociale, adresse, CA, dirigeant, CMS et catalogue.
      </p>
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
        <span className="block h-full bg-blue-600 transition-all" style={{ width: `${Math.round((done / Math.max(1, done + remaining)) * 100)}%` }} />
      </span>
      <p className="text-xs text-blue-800/80">
        {error ? "Pause : réessaie en rechargeant la page (la nuit, le reste se fait tout seul)." : "Tu peux continuer à travailler : laisse juste cet onglet ouvert. Page fermée, le reste se fait la nuit."}
      </p>
    </div>
  );
}
