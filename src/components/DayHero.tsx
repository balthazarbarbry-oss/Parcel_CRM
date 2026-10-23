"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { format } from "date-fns";
import { fillProspectQueue } from "@/app/actions";
import { formatDuration } from "@/lib/sessions";
import type { DayPlan } from "@/lib/dayPlan";
import type { DayStats } from "@/lib/stats";

/**
 * En-tête de « Ma journée » : où j'en suis (barre de progression, série, points), ce qui presse (rappel dont l'heure approche)
 * et un seul gros bouton pour démarrer. La journée est préparée toute seule ; on peut ajouter des prospects d'un clic.
 */
export function DayHero({
  stats,
  plan,
  remaining,
  remainingMinutes,
  startHref,
  isToday,
  soon,
  canFill,
  unratedHidden,
}: {
  stats: DayStats | null;
  plan: DayPlan | null;
  remaining: number;
  remainingMinutes: number;
  startHref: string | null;
  isToday: boolean;
  soon: { id: string; at: string; label: string; contact: string | null; href: string | null } | null;
  canFill: boolean;
  unratedHidden: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [flash, setFlash] = useState<string | null>(null);
  const done = stats?.actions ?? 0;
  const total = done + remaining;
  const pct = total ? Math.round((done / total) * 100) : 100;
  const addedTotal = plan ? plan.added.CALL + plan.added.EMAIL + plan.added.LINKEDIN : 0;
  // Journées préparées avant WhatsApp : pas de compte WhatsApp enregistré.
  const dueTotal = plan ? plan.due.CALL + plan.due.EMAIL + plan.due.LINKEDIN + (plan.due.WHATSAPP ?? 0) : 0;

  function fill(channel: "CALL" | "EMAIL" | "LINKEDIN", count: number) {
    startTransition(async () => {
      try {
        const r = await fillProspectQueue(channel, count);
        setFlash(r.added ? `+${r.added} prospect${r.added > 1 ? "s" : ""} dans ta file` : "Plus de prospect disponible sur ce canal");
        router.refresh();
      } catch (e) {
        setFlash(e instanceof Error ? e.message : "Échec");
      }
    });
  }

  return (
    <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-900 text-white shadow-sm" data-testid="day-hero">
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl font-bold">{isToday ? "Ma journée" : "Ce jour-là"}</h2>
            {stats && (
              <span className="text-sm text-blue-200">
                {done} action{done > 1 ? "s" : ""} faite{done > 1 ? "s" : ""} · {remaining} à faire
                {remaining > 0 ? ` · encore ≈ ${formatDuration(remainingMinutes)}` : ""}
              </span>
            )}
            {!stats && (
              <span className="text-sm text-blue-200">
                {remaining} tâche{remaining > 1 ? "s" : ""} de prospection{remaining > 0 ? ` · ≈ ${formatDuration(remainingMinutes)}` : ""}
              </span>
            )}
          </div>
          {stats && (
            <div className="flex items-center gap-3" aria-label="Avancement de la journée">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-lime-300 transition-all duration-700" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-12 text-right text-sm font-bold tabular-nums">{pct} %</span>
            </div>
          )}
          {stats && (
            <div className="flex flex-wrap gap-2 text-sm">
              <Chip title="Jours ouvrés d'affilée avec au moins une action">🔥 {stats.streak} jour{stats.streak > 1 ? "s" : ""} d&apos;affilée</Chip>
              <Chip title="Appel 3 points, mail ou message 1, démo décrochée 10">⭐ {stats.points} pts</Chip>
              <Chip>📞 {stats.calls}</Chip>
              <Chip>✉️ {stats.messages}</Chip>
              {stats.demos > 0 && <Chip>🎯 {stats.demos} démo{stats.demos > 1 ? "s" : ""}</Chip>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          {startHref ? (
            <Link
              href={startHref}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-lg font-bold text-blue-950 shadow-lg transition-transform hover:-translate-y-0.5 hover:bg-blue-50"
            >
              ▶ {done > 0 ? "Continuer" : "Démarrer"}
            </Link>
          ) : (
            <span className="rounded-xl bg-white/10 px-5 py-3 text-center font-semibold">Piste dégagée 🎉</span>
          )}
          {canFill && (
            <div className="flex flex-wrap justify-end gap-1.5 text-xs">
              <span className="self-center text-blue-200">Ajouter des prospects à ta file :</span>
              <button type="button" disabled={pending} onClick={() => fill("CALL", 5)} className="rounded-full bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20 disabled:opacity-50">
                5 à appeler
              </button>
              <button type="button" disabled={pending} onClick={() => fill("EMAIL", 10)} className="rounded-full bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20 disabled:opacity-50">
                10 à contacter par mail
              </button>
              <button type="button" disabled={pending} onClick={() => fill("LINKEDIN", 10)} className="rounded-full bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20 disabled:opacity-50">
                10 sur LinkedIn
              </button>
            </div>
          )}
          {flash && <span className="text-right text-xs text-emerald-200">{flash}</span>}
        </div>
      </div>

      {soon && (
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 bg-amber-400 px-5 py-3 text-sm text-slate-900 sm:px-6">
          <span className="text-lg" aria-hidden>
            ⏰
          </span>
          <span className="font-bold tabular-nums">{soon.at}</span>
          <span className="min-w-0 flex-1">
            <strong>{soon.label}</strong>
            {soon.contact ? ` · ${soon.contact}` : ""} : c&apos;est maintenant.
          </span>
          {soon.href && (
            <Link href={soon.href} className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-black">
              Y aller →
            </Link>
          )}
        </div>
      )}

      {(plan || stats || unratedHidden > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 bg-black/15 px-5 py-2 text-xs text-blue-100 sm:px-6">
          {plan && !plan.pending && (
            <span>
              Journée préparée à {format(new Date(plan.at), "HH:mm")} : {dueTotal} tâche{dueTotal > 1 ? "s" : ""} déjà due{dueTotal > 1 ? "s" : ""}
              {addedTotal > 0 ? ` + ${addedTotal} nouveau${addedTotal > 1 ? "x" : ""} prospect${addedTotal > 1 ? "s" : ""}` : ""}
              {plan.freeRatio < 1 ? ` (agenda libre à ${Math.round(plan.freeRatio * 100)} %)` : ""}.
            </span>
          )}
          {isToday && stats && (
            <Link href="/calendar?view=day&who=me" className="font-semibold underline">
              Voir ma journée dans l&apos;agenda
            </Link>
          )}
          {plan && (
            <Link href="/gestion#journee" className="font-semibold underline">
              Régler ma journée
            </Link>
          )}
          {unratedHidden > 0 && (
            <Link href="/tri" className="font-semibold text-amber-200 underline">
              {unratedHidden} tâche{unratedHidden > 1 ? "s" : ""} attend{unratedHidden > 1 ? "ent" : ""} une pertinence : les classer dans Tri
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

function Chip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="rounded-full bg-white/10 px-3 py-1 font-semibold">
      {children}
    </span>
  );
}
