"use client";

import { useEffect, useSyncExternalStore } from "react";
import { PhoneIcon } from "@/components/ChannelIcons";

const noSubscribe = () => () => {};

/** Nombre d'appels du jour à l'ouverture de la session, gardé dans l'onglet (posé au premier passage ; vide si le stockage est bloqué). */
function sessionStart(key: string, today: number): number | null {
  try {
    const saved = sessionStorage.getItem(key);
    if (saved !== null && Number.isFinite(Number(saved)) && Number(saved) <= today) return Number(saved);
    sessionStorage.setItem(key, String(today));
    return today;
  } catch {
    return null;
  }
}

/**
 * Compteur d'appels d'une session de prospection : appels notés depuis le début de la session, et dans la journée.
 * `today` vient du serveur (rafraîchi après chaque résultat) ; la session part du nombre du jour à son ouverture, gardé dans l'onglet
 * sous `sessionKey` (absent : seulement le total du jour). `clear` efface les sessions dont la clé commence ainsi (retour au choix du secteur).
 */
export function CallCounter({ today, sessionKey = null, clear }: { today: number; sessionKey?: string | null; clear?: string }) {
  const start = useSyncExternalStore(noSubscribe, () => (sessionKey ? sessionStart(sessionKey, today) : null), () => null);
  useEffect(() => {
    if (!clear) return;
    try {
      for (const k of Object.keys(sessionStorage)) if (k.startsWith(clear)) sessionStorage.removeItem(k);
    } catch {
      // Stockage bloqué : rien à effacer.
    }
  }, [clear]);
  const session = start === null ? 0 : Math.max(0, today - start);
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm ring-1 ring-slate-200" data-testid="call-counter" title="Appels notés (un résultat d'appel enregistré)">
      <PhoneIcon className="h-4 w-4 text-violet-600" />
      {sessionKey && (
        <>
          <span>
            <strong className="tabular-nums text-slate-900" data-testid="calls-session">{session}</strong> cette session
          </span>
          <span aria-hidden className="text-slate-300">·</span>
        </>
      )}
      <span>
        <strong className="tabular-nums text-slate-900" data-testid="calls-today">{today}</strong> aujourd&apos;hui
      </span>
    </span>
  );
}
