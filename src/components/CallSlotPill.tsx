"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Phone } from "lucide-react";
import { minutesUntil, nextSlot, slotAt, type Slot } from "@/lib/callSlots";
import { isOffDay } from "@/lib/dates";

const subscribeClock = (cb: () => void) => {
  const t = setInterval(cb, 30_000);
  return () => clearInterval(t);
};
const clockTick = () => Math.floor(Date.now() / 30_000);

/**
 * Barre du haut : pendant un créneau d'appels, une pastille mène droit à la file d'appels (avec les appels faits aujourd'hui) ;
 * un quart d'heure avant, elle annonce le créneau. Rien en dehors, ni le week-end.
 */
export function CallSlotPill({ slots, callsToday }: { slots: Slot[]; callsToday: number }) {
  // Heure du navigateur, relue toutes les 30 secondes (rien côté serveur : le créneau dépend de l'heure locale).
  const tick = useSyncExternalStore(subscribeClock, clockTick, () => null);
  const now = tick === null ? null : new Date();
  if (!now || isOffDay(now)) return null;
  const current = slotAt(slots, now);
  const next = current ? null : nextSlot(slots, now);
  const soon = next && minutesUntil(next, now) <= 15 ? next : null;
  if (!current && !soon) return null;
  return (
    <Link
      href="/prospecter?canal=CALL"
      data-testid="call-slot"
      className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold ${current ? "animate-pulse bg-emerald-500 text-white hover:bg-emerald-400" : "bg-white/15 text-white hover:bg-white/25"}`}
      title={current ? "Créneau d'appels en cours : appelle tes fiches A, mobiles et lignes directes d'abord" : "Créneau d'appels bientôt"}
    >
      <Phone aria-hidden className="h-3.5 w-3.5" />
      {current ? `Créneau d'appels jusqu'à ${current.end} · ${callsToday} appel${callsToday > 1 ? "s" : ""}` : `Créneau d'appels à ${soon!.start}`}
    </Link>
  );
}
