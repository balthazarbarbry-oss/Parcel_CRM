"use client";

import { useEffect, useSyncExternalStore } from "react";
import { PhoneIcon } from "@/components/ChannelIcons";
import type { CallStats } from "@/lib/prospectQueue";

const noSubscribe = () => () => {};
const pack = (s: CallStats) => `${s.calls},${s.talks},${s.positives}`;

/** Stats du jour à l'ouverture de la session, gardées dans l'onglet (posées au premier passage ; vide si le stockage est bloqué). */
function sessionStart(key: string, today: CallStats): string | null {
  try {
    const saved = sessionStorage.getItem(key);
    const parts = saved?.split(",").map(Number) ?? [];
    if (parts.length === 3 && parts.every(Number.isFinite) && parts[0] <= today.calls && parts[1] <= today.talks && parts[2] <= today.positives) return saved!;
    sessionStorage.setItem(key, pack(today));
    return pack(today);
  } catch {
    return null;
  }
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)} %` : "—");

function Block({ label, s, testId }: { label: string; s: CallStats; testId: string }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5" data-testid={testId}>
      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
      <span>
        <strong className="tabular-nums text-slate-900" data-stat="calls">{s.calls}</strong> appel{s.calls > 1 ? "s" : ""}
      </span>
      <span title="Discussions : la personne a décroché et vous avez parlé (part des appels)">
        <strong className="tabular-nums text-slate-900" data-stat="talks">{s.talks}</strong> discussion{s.talks > 1 ? "s" : ""}{" "}
        <span className="text-slate-500">({pct(s.talks, s.calls)})</span>
      </span>
      <span title="Réponses positives : intéressé (démo ou en attente), ou étape client qui avance (part des discussions)">
        <strong className="tabular-nums text-emerald-700" data-stat="positives">{s.positives}</strong> positive{s.positives > 1 ? "s" : ""}{" "}
        <span className="text-slate-500">({pct(s.positives, s.talks)} des discussions)</span>
      </span>
    </span>
  );
}

/**
 * Barre de stats des sessions de prospection : appels, discussions et réponses positives de la journée (tous les appels notés, d'où qu'ils
 * viennent) et de la session en cours. `today` vient du serveur (rafraîchi après chaque résultat) ; la session part des stats du jour à son
 * ouverture, gardées dans l'onglet sous `sessionKey` (absent : la journée seulement). `clear` efface les sessions dont la clé commence ainsi.
 */
export function CallStatsBar({ today, sessionKey = null, clear, className = "" }: { today: CallStats; sessionKey?: string | null; clear?: string; className?: string }) {
  const start = useSyncExternalStore(noSubscribe, () => (sessionKey ? sessionStart(sessionKey, today) : null), () => null);
  useEffect(() => {
    if (!clear) return;
    try {
      for (const k of Object.keys(sessionStorage)) if (k.startsWith(clear)) sessionStorage.removeItem(k);
    } catch {
      // Stockage bloqué : rien à effacer.
    }
  }, [clear]);
  const [c, t, p] = start ? start.split(",").map(Number) : [today.calls, today.talks, today.positives];
  const session: CallStats = { calls: Math.max(0, today.calls - c), talks: Math.max(0, today.talks - t), positives: Math.max(0, today.positives - p) };
  return (
    <div
      className={`flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-2xl bg-white/90 px-4 py-2.5 text-sm text-slate-700 shadow-sm ring-1 ring-black/5 backdrop-blur ${className}`}
      data-testid="call-stats"
      role="status"
      aria-label="Statistiques d'appels"
    >
      <PhoneIcon className="h-4 w-4 shrink-0 text-violet-600" />
      <Block label="Aujourd'hui" s={today} testId="call-stats-today" />
      {sessionKey && (
        <>
          <span aria-hidden className="hidden h-4 w-px bg-slate-200 sm:block" />
          <Block label="Cette session" s={session} testId="call-stats-session" />
        </>
      )}
    </div>
  );
}
