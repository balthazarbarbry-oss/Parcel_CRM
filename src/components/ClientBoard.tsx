"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useState, useTransition, type DragEvent } from "react";
import Link from "next/link";
import { updateCompanyStatus } from "@/app/actions";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import { WarmthDots } from "@/components/WarmthDots";
import { TierPill } from "@/components/TierPill";
import type { PipelineStatus } from "@/generated/prisma";
import { STAGE_INFO, friseOf } from "@/lib/clientCycle";
import type { AlertLevel, BoardClient, StatusBar } from "@/lib/clientBoard";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { euros } from "@/lib/format";
import { pipelineStatusLabels, pipelineStatusSolid } from "@/lib/labels";
import { NO_TIER_LABEL, TIERS, TIER_COLORS, TIER_LABELS, TIER_PROFILES, type Tier } from "@/lib/tierRules";
import { card, field, pageTitle, sectionTitle } from "@/lib/ui";
import { useUrlParam } from "@/lib/useUrlParam";

/** Colonnes d'une ligne de client (et de l'en-tête de sa frise) : qui, où il en est, la suite. */
const ROW = "lg:grid-cols-[12.5rem_minmax(0,1fr)_14rem]";
const LEVELS: Record<AlertLevel, { dot: string; text: string; rank: number }> = {
  late: { dot: "bg-red-500", text: "text-red-600", rank: 0 },
  today: { dot: "bg-sky-500", text: "text-sky-700", rank: 1 },
  watch: { dot: "bg-amber-500", text: "text-amber-700", rank: 2 },
};
const PREVIEW = 6;

const columnsOf = (tier: Tier | null) => ({ gridTemplateColumns: friseOf(tier).map((s) => `${s.width}fr`).join(" ") });
const byPosition = (a: BoardClient, b: BoardClient) => b.position - a.position || a.name.localeCompare(b.name, "fr");
const urgency = (a: BoardClient, b: BoardClient) => LEVELS[a.alert!.level].rank - LEVELS[b.alert!.level].rank || a.name.localeCompare(b.name, "fr");
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function Owner({ name }: { name: string }) {
  return (
    <span title={name} className="pill-mono flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** La frise d'un client : chaque étape est un segment, rempli jusqu'à sa position. Sous chaque étape, sa date. */
function Frise({ c }: { c: BoardClient }) {
  const late = c.lateDays > 0;
  const fill = late ? "bg-red-500" : c.tier ? TIER_COLORS[c.tier].split(" ")[0] : "bg-slate-500";
  return (
    <div data-testid="client-frise" data-position={c.position} data-stage={c.current}>
      <div className="relative h-5" role="img" aria-label={`${c.name} : ${c.label}`}>
        <div className="absolute inset-x-0 top-1/2 flex h-1.5 -translate-y-1/2 gap-0.5">
          {c.stages.map((s) => (
            <span key={s.key} style={{ flexGrow: s.width, flexBasis: 0 }} className="relative overflow-hidden rounded-full bg-slate-200">
              <span className={`absolute inset-y-0 left-0 ${fill}`} style={{ width: `${Math.min(100, Math.max(0, ((c.position - s.offset) / s.width) * 100))}%` }} />
            </span>
          ))}
        </div>
        <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--color-white)] shadow ${fill}`} style={{ left: `${c.position}%` }} />
      </div>
      <div className="grid text-xs tabular-nums" style={columnsOf(c.tier)}>
        {c.stages.map((s) => (
          <span key={s.key} className={`truncate pr-0.5 text-right ${s.state === "current" ? "font-semibold text-slate-800" : "text-slate-500"}`}>
            {s.day}
          </span>
        ))}
      </div>
    </div>
  );
}

/** La suite d'un client : la prochaine tâche, sinon la raison de s'en occuper. */
function NextLine({ c }: { c: BoardClient }) {
  if (!c.next) return <p className="truncate text-amber-700">{c.alert?.text ?? c.lastExchange}</p>;
  if (c.next.isMilestone && !c.next.tone) return <p className="truncate text-slate-500">{c.lastExchange}</p>;
  return <p className={`truncate ${c.next.tone ? `font-semibold ${LEVELS[c.next.tone].text}` : "text-slate-500"}`}>{c.next.text}</p>;
}

function ClientRow({ c }: { c: BoardClient }) {
  return (
    <article
      onClick={(e) => {
        if (!(e.target as Element).closest("a")) e.currentTarget.querySelector("a")?.click();
      }}
      className={`grid cursor-pointer grid-cols-1 items-center gap-x-5 gap-y-2 border-t border-black/5 px-4 py-2.5 transition-colors hover:bg-slate-50 ${ROW}`}
      data-company={c.id}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {c.owner ? <Owner name={c.owner.name} /> : <span className="h-7 w-7 shrink-0 rounded-full border border-dashed border-slate-300" title="Sans responsable" />}
        <div className="min-w-0">
          <Link href={`/companies/${c.id}`} className="block max-w-full truncate text-left text-sm font-semibold text-slate-900">
            {c.alert && <span className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${LEVELS[c.alert.level].dot}`} title={c.alert.text} />}
            {c.name}
          </Link>
          <p className="truncate text-xs text-slate-500">{c.contact?.name ?? "Aucun contact"}</p>
        </div>
      </div>
      <Frise c={c} />
      <div className="min-w-0 text-xs">
        <p className={`truncate font-semibold ${c.lateDays > 0 ? "text-red-600" : "text-slate-800"}`}>
          {c.label}
          {c.lateDays > 0 && ` · dépassé de ${c.lateDays} j`}
        </p>
        <NextLine c={c} />
        {c.note && <p className="truncate italic text-slate-500">{c.note}</p>}
      </div>
    </article>
  );
}

/** Une frise par Tier : les étapes de son cycle en tête, avec le nombre de clients à chacune. */
function TierSection({ tier, clients }: { tier: Tier | null; clients: BoardClient[] }) {
  const frise = friseOf(tier);
  if (!clients.length) {
    return (
      <div className={`${card} flex items-center gap-2 px-4 py-2.5 text-sm text-slate-500`} data-testid={`tier-cycle-${tier ?? "none"}`}>
        {tier && <TierPill tier={tier} />}
        {tier ? TIER_LABELS[tier] : NO_TIER_LABEL} : aucun client en cours
      </div>
    );
  }
  return (
    <section className={`${card} overflow-hidden`} data-testid={`tier-cycle-${tier ?? "none"}`}>
      <header className="flex flex-col gap-2 px-4 pb-2 pt-3">
        <h2 className={`flex flex-wrap items-center gap-x-2 ${sectionTitle}`}>
          {tier && <TierPill tier={tier} />}
          {tier ? TIER_LABELS[tier] : NO_TIER_LABEL}
          {tier && <span className="text-sm font-normal text-slate-500">Cycle de {TIER_PROFILES[tier].cycle}</span>}
        </h2>
        <div className={`grid grid-cols-1 gap-x-5 ${ROW}`}>
          <span className="hidden lg:block" />
          <div className="grid text-xs leading-tight" style={columnsOf(tier)}>
            {frise.map((s) => {
              const n = clients.filter((c) => c.current === s.key).length;
              return (
                <span key={s.key} className="min-w-0 truncate pr-1 last:overflow-visible last:pr-0">
                  <span className="font-semibold text-slate-700">{STAGE_INFO[s.key].short}</span>
                  {n > 0 && <span className="hidden text-slate-500 sm:inline"> · {n}</span>}
                </span>
              );
            })}
          </div>
        </div>
      </header>
      {[...clients].sort(byPosition).map((c) => (
        <ClientRow key={c.id} c={c} />
      ))}
    </section>
  );
}

/** Vue par statut : une section par statut, dans l'ordre du cycle (les pilotes et l'attente de production n'existent qu'en Tier 1 et 2). */
const STATUS_SECTIONS: { status: PipelineStatus; hint?: string }[] = [
  { status: "DEMO_SCHEDULED" },
  { status: "AWAITING_TEST" },
  { status: "TESTING" },
  { status: "PILOT_1", hint: "Tier 1 et 2" },
  { status: "PILOT_2", hint: "Tier 1 et 2" },
  { status: "AWAITING_PRODUCTION", hint: "Tier 1 et 2" },
  { status: "DEPLOYMENT" },
  { status: "STANDBY" },
  { status: "DORMANT" },
];

/** Ligne d'avancement dans l'étape : démo qui approche, test ou pilote en cours (rouge une fois la date dépassée). */
function ProgressLine({ bar }: { bar: StatusBar }) {
  return (
    <div className="flex items-center gap-2" data-testid="status-bar" data-ratio={Math.round(bar.ratio * 100)}>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200">
        <div className={`h-full rounded-full ${bar.late ? "bg-red-500" : "bg-gradient-to-r from-orange-500 to-amber-400"}`} style={{ width: `${Math.round(bar.ratio * 100)}%` }} />
      </div>
      <span className={`shrink-0 text-xs tabular-nums ${bar.late ? "font-semibold text-red-600" : "text-slate-500"}`}>{bar.text}</span>
    </div>
  );
}

/** Un client dans la vue par statut : qui, ce qui compte à son étape (date, avancement, chaleur, notes), la suite. */
function StatusRow({ c }: { c: BoardClient }) {
  const warm = c.status === "AWAITING_TEST" || c.status === "STANDBY";
  return (
    <article
      onClick={(e) => {
        if (!(e.target as Element).closest("a")) e.currentTarget.querySelector("a")?.click();
      }}
      className="grid cursor-pointer grid-cols-1 items-center gap-x-5 gap-y-2 border-t border-black/5 px-4 py-2.5 transition-colors hover:bg-slate-50 lg:grid-cols-[16rem_minmax(0,1fr)_14rem]"
      data-company={c.id}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {c.owner ? <Owner name={c.owner.name} /> : <span className="h-7 w-7 shrink-0 rounded-full border border-dashed border-slate-300" title="Sans responsable" />}
        <div className="min-w-0">
          <span className="flex items-center gap-1.5">
            <Link href={`/companies/${c.id}`} className="min-w-0 truncate text-left text-sm font-semibold text-slate-900">
              {c.alert && <span className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${LEVELS[c.alert.level].dot}`} title={c.alert.text} />}
              {c.name}
            </Link>
            <TierPill tier={c.tier} />
          </span>
          <p className="truncate text-xs text-slate-500">{c.contact?.name ?? "Aucun contact"}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-xs" data-testid="status-detail">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-slate-800">{c.detail.primary}</span>
          {warm && <WarmthDots value={c.warmth} />}
        </span>
        {c.detail.bar && <ProgressLine bar={c.detail.bar} />}
        {c.detail.lines.map((l) => (
          <span key={l} className="line-clamp-2 text-slate-600" title={l}>
            {l}
          </span>
        ))}
        {c.note && <span className="truncate italic text-slate-500">{c.note}</span>}
      </div>
      <div className="min-w-0 text-xs">
        <NextLine c={c} />
      </div>
    </article>
  );
}

function StatusSection({ status, hint, clients }: { status: PipelineStatus; hint?: string; clients: BoardClient[] }) {
  const solid = pipelineStatusSolid[status];
  const head = (
    <h2 className="flex flex-wrap items-center gap-2">
      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${solid.bg} ${solid.text}`}>{pipelineStatusLabels[status]}</span>
      <span className="text-sm tabular-nums text-slate-500">{clients.length}</span>
      {hint && <span className="text-xs text-slate-500">· {hint}</span>}
    </h2>
  );
  if (!clients.length) {
    return (
      <div className={`${card} flex items-center gap-3 px-4 py-2.5`} data-testid={`clients-status-${status}`}>
        {head}
      </div>
    );
  }
  return (
    <section className={`${card} overflow-hidden`} data-testid={`clients-status-${status}`}>
      <header className="px-4 pb-2 pt-3">{head}</header>
      {[...clients].sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, "fr")).map((c) => (
        <StatusRow key={c.id} c={c} />
      ))}
    </section>
  );
}

/**
 * Carrousel : un onglet par statut (même style que la page d'accueil du site), le statut choisi dans une grande carte de verre.
 * Flèches (ou ← → au clavier) pour passer au statut voisin ; le statut choisi reste dans l'adresse (?statut=).
 */
function StatusCarousel({ clients }: { clients: BoardClient[] }) {
  const [param, setParam] = useUrlParam("statut");
  const counts = STATUS_SECTIONS.map(({ status }) => clients.filter((c) => c.status === status).length);
  const chosen = STATUS_SECTIONS.findIndex((s) => s.status === param);
  const i = chosen >= 0 ? chosen : Math.max(0, counts.findIndex((n) => n > 0));
  const n = STATUS_SECTIONS.length;
  const go = (k: number) => setParam(STATUS_SECTIONS[(k + n) % n].status);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      const k = (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
      setParam(STATUS_SECTIONS[k].status);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const { status, hint } = STATUS_SECTIONS[i];
  const list = clients.filter((c) => c.status === status).sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, "fr"));
  const solid = pipelineStatusSolid[status];
  const label = (k: number) => pipelineStatusLabels[STATUS_SECTIONS[(k + n) % n].status];
  return (
    <div className="flex flex-col gap-4" data-testid="clients-carousel">
      <div role="tablist" aria-label="Statuts" className="flex snap-x gap-1 overflow-x-auto border-b border-slate-200">
        {STATUS_SECTIONS.map((s, k) => (
          <button
            key={s.status}
            type="button"
            role="tab"
            id={`carousel-tab-${s.status}`}
            aria-selected={k === i}
            aria-controls="carousel-panel"
            onClick={() => go(k)}
            className={`relative shrink-0 snap-start whitespace-nowrap px-4 pb-3 pt-1 text-sm font-semibold transition-colors ${k === i ? "text-slate-900" : "text-slate-500 hover:text-slate-800"}`}
            data-tab={s.status}
          >
            {pipelineStatusLabels[s.status]} <span className="text-xs font-normal tabular-nums opacity-70">{counts[k]}</span>
            {k === i && <span aria-hidden className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-brand" />}
          </button>
        ))}
      </div>
      <div className="rounded-[1.75rem] bg-white/50 p-2 ring-1 ring-black/5 backdrop-blur-sm">
        <section
          key={status}
          id="carousel-panel"
          role="tabpanel"
          aria-labelledby={`carousel-tab-${status}`}
          className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5 motion-safe:animate-[slideUp_.25s_ease-out]"
          data-panel={status}
        >
          <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <h2 className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-sm font-bold ${solid.bg} ${solid.text}`}>{pipelineStatusLabels[status]}</span>
              <span className="text-sm tabular-nums text-slate-500">
                {list.length} client{list.length > 1 ? "s" : ""}
              </span>
              {hint && <span className="text-xs text-slate-500">· {hint}</span>}
            </h2>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => go(i - 1)} className="rounded-full p-2 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" aria-label={`Statut précédent : ${label(i - 1)}`} title={label(i - 1)}>
                <ChevronLeft aria-hidden className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => go(i + 1)} className="rounded-full p-2 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" aria-label={`Statut suivant : ${label(i + 1)}`} title={label(i + 1)}>
                <ChevronRight aria-hidden className="h-4 w-4" />
              </button>
            </span>
          </header>
          {list.length ? list.map((c) => <StatusRow key={c.id} c={c} />) : <p className="border-t border-black/5 px-5 py-8 text-center text-sm text-slate-500">Aucun client à ce statut.</p>}
        </section>
      </div>
    </div>
  );
}

/** Déployés et clients à recontacter : hors de la frise, une petite carte suffit. */
function CompactGroup({ title, hint, clients, testId, showPrice }: { title: string; hint?: string; clients: BoardClient[]; testId: string; showPrice: boolean }) {
  if (!clients.length) return null;
  return (
    <section className="flex flex-col gap-2" data-testid={testId}>
      <h2 className="flex items-baseline gap-2">
        <span className={sectionTitle}>{title}</span>
        <span className="text-sm tabular-nums text-slate-500">{clients.length}</span>
        {hint && <span className="text-sm font-semibold text-slate-700">{hint}</span>}
      </h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
        {clients.map((c) => (
          <div key={c.id} className={card}>
            <Link href={`/companies/${c.id}`} className="flex w-full min-w-0 flex-col gap-0.5 rounded-xl p-3 text-left text-xs transition-colors hover:bg-slate-50" data-compact={c.id}>
              <span className="flex w-full items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{c.name}</span>
                {showPrice && c.price ? <span className="shrink-0 font-semibold tabular-nums text-slate-700">{euros(c.price)}/mois</span> : null}
                <TierPill tier={c.tier} />
              </span>
              {c.status === "STANDBY" || c.status === "DORMANT" ? (
                <>
                  <span className="flex w-full items-center justify-between gap-2 text-slate-500">
                    <span className="truncate">{c.next?.text ?? c.alert?.text}</span>
                    {c.status === "STANDBY" && <WarmthDots value={c.warmth} />}
                  </span>
                  <span className="line-clamp-2 w-full text-slate-600" title={c.recontactSummary ?? undefined}>
                    {c.recontactSummary ?? c.lastExchange}
                  </span>
                </>
              ) : (
                <>
                  <span className="w-full truncate text-slate-500">{c.label}</span>
                  <span className="w-full truncate text-slate-500">{c.next?.text ?? c.lastExchange}</span>
                </>
              )}
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}

function TodoCard({ clients }: { clients: BoardClient[] }) {
  const [all, setAll] = useState(false);
  const list = [...clients].sort(urgency);
  return (
    <section className={`${card} flex flex-col gap-1 p-3`} data-testid="clients-todo">
      <h2 className={`flex items-baseline gap-2 px-1 pb-1 ${sectionTitle}`}>
        À traiter <span className="text-sm font-normal tabular-nums text-slate-500">{list.length}</span>
      </h2>
      {list.length === 0 && <p className="px-1 pb-1 text-sm text-slate-500">Rien d&apos;urgent, tous les clients suivent leur cours.</p>}
      <ul className="flex flex-col">
        {(all ? list : list.slice(0, PREVIEW)).map((c) => (
          <li key={c.id} className="flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-slate-50">
            <span className={`h-2 w-2 shrink-0 rounded-full ${LEVELS[c.alert!.level].dot}`} />
            <Link href={`/companies/${c.id}`} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
              <span className={`block truncate text-xs ${LEVELS[c.alert!.level].text}`}>{c.alert!.text}</span>
            </Link>
            {c.next?.tone && c.next.href && (
              <Link href={c.next.href} className="shrink-0 rounded-md px-2 py-2 text-xs font-semibold text-slate-700 underline hover:text-slate-900">
                Traiter
              </Link>
            )}
          </li>
        ))}
      </ul>
      {list.length > PREVIEW && (
        <button type="button" onClick={() => setAll(!all)} className="self-start px-1 pt-1 text-xs font-semibold text-slate-500 hover:text-slate-900">
          {all ? "Réduire" : `Voir les ${list.length - PREVIEW} autres`}
        </button>
      )}
    </section>
  );
}

/** Les prochains jalons du cycle (démos, fins de test et de pilote), jour par jour. */
function UpcomingCard({ clients }: { clients: BoardClient[] }) {
  const [all, setAll] = useState(false);
  const list = clients.filter((c) => c.milestone).sort((a, b) => a.milestone!.at - b.milestone!.at);
  const seen = all ? list : list.slice(0, PREVIEW);
  return (
    <section className={`${card} flex flex-col gap-1 p-3`} data-testid="clients-upcoming">
      <h2 className={`flex items-baseline gap-2 px-1 pb-1 ${sectionTitle}`}>
        À venir <span className="text-sm font-normal text-slate-500">14 jours</span>
      </h2>
      {list.length === 0 && <p className="px-1 pb-1 text-sm text-slate-500">Aucun jalon dans les 14 prochains jours.</p>}
      <ul className="flex flex-col">
        {seen.map((c) => (
          <li key={c.id}>
            <Link href={`/companies/${c.id}`} className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left hover:bg-slate-50">
              <span className="w-16 shrink-0 text-xs font-semibold capitalize text-slate-500">{c.milestone!.day}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                <span className="block truncate text-xs text-slate-500">
                  {c.milestone!.text}
                  {c.milestone!.time && ` · ${c.milestone!.time}`}
                  {c.milestone!.estimated && " · à confirmer"}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {list.length > PREVIEW && (
        <button type="button" onClick={() => setAll(!all)} className="self-start px-1 pt-1 text-xs font-semibold text-slate-500 hover:text-slate-900">
          {all ? "Réduire" : `Voir les ${list.length - PREVIEW} autres`}
        </button>
      )}
    </section>
  );
}

function Tile({ label, value, hint, tone = "", onClick, on = false, testId }: { label: string; value: string | number; hint: string; tone?: string; onClick?: () => void; on?: boolean; testId?: string }) {
  const body = (
    <>
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className={`text-2xl font-semibold tabular-nums tracking-tight ${tone || "text-slate-900"}`}>{value}</span>
      <span className="line-clamp-2 text-xs text-slate-500">{hint}</span>
    </>
  );
  const box = "flex h-full w-full min-w-0 flex-col gap-0.5 rounded-xl px-4 py-3 text-left";
  return (
    <div className={`${card} ${on ? "ring-2 ring-slate-900" : ""}`} data-testid={testId}>
      {onClick ? (
        <button type="button" onClick={onClick} aria-pressed={on} className={`${box} transition-colors hover:bg-slate-50`}>
          {body}
        </button>
      ) : (
        <div className={box}>{body}</div>
      )}
    </div>
  );
}

function StageCard({ c }: { c: BoardClient }) {
  return (
    <div className={card} data-stage-card={c.id}>
      <Link href={`/companies/${c.id}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)} className="flex w-full min-w-0 flex-col gap-1 rounded-xl p-3 text-left text-xs transition-colors hover:bg-slate-50 active:cursor-grabbing">
        <span className="flex w-full items-center gap-2">
          {c.alert && <span className={`h-2 w-2 shrink-0 rounded-full ${LEVELS[c.alert.level].dot}`} title={c.alert.text} />}
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{c.name}</span>
          <TierPill tier={c.tier} />
        </span>
        <span className="w-full truncate text-slate-500">
          {c.contact?.name ?? "Aucun contact"}
          {c.owner ? ` · ${c.owner.name}` : ""}
        </span>
        <span className={`w-full truncate ${c.lateDays > 0 ? "font-semibold text-red-600" : "text-slate-800"}`}>{c.label}</span>
        {c.alert ? <span className={`w-full truncate ${LEVELS[c.alert.level].text}`}>{c.alert.text}</span> : c.next && <span className="w-full truncate text-slate-500">{c.next.text}</span>}
        {(c.status === "STANDBY" || c.status === "DORMANT") && (
          <>
            {c.status === "STANDBY" && <WarmthDots value={c.warmth} />}
            {c.recontactSummary && (
              <span className="line-clamp-2 w-full text-slate-600" title={c.recontactSummary}>
                {c.recontactSummary}
              </span>
            )}
          </>
        )}
      </Link>
    </div>
  );
}

/** Par étape : une colonne par statut, glisser une carte change le client d'étape (même pop-up que sur la fiche). */
function StageBoard({ clients, onMove }: { clients: BoardClient[]; onMove: (id: string, status: PipelineStatus) => void }) {
  const [over, setOver] = useState<PipelineStatus | null>(null);
  const zone = (status: PipelineStatus) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(status);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      setOver(null);
      onMove(e.dataTransfer.getData("text/plain"), status);
    },
  });
  return (
    <div className="flex snap-x gap-3 overflow-x-auto pb-3" data-testid="clients-stages">
      {FOLLOW_STATUSES.map((status) => {
        const list = clients.filter((c) => c.status === status).sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, "fr"));
        const solid = pipelineStatusSolid[status];
        return (
          <section key={status} {...zone(status)} className={`flex min-h-64 w-64 shrink-0 snap-start flex-col gap-2 rounded-xl border p-2 transition-colors ${over === status ? "border-slate-500 bg-slate-100" : "border-black/10 bg-slate-50"}`}>
            <header className="flex items-center justify-between gap-2 px-1 pt-1">
              <span className={`truncate rounded-full px-2.5 py-1 text-xs font-bold ${solid.bg} ${solid.text}`}>{pipelineStatusLabels[status]}</span>
              <span className="text-sm font-semibold tabular-nums text-slate-500">{list.length}</span>
            </header>
            {list.map((c) => (
              <StageCard key={c.id} c={c} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

/**
 * Clients : ce qui est à traiter et ce qui arrive (colonne de droite), chaque client sur la frise de son Tier, ou par étape.
 * Un clic sur un client ouvre l'aperçu de sa fiche (CompanyPeek) : avancer d'étape, noter, planifier, sans quitter la page. Tout se filtre dans le navigateur.
 */
export function ClientBoard({ clients, canEdit }: { clients: BoardClient[]; canEdit: boolean }) {
  const [vue, setVue] = useUrlParam("vue");
  const [who, setWho] = useUrlParam("resp");
  const [only, setOnly] = useUrlParam("filtre");
  const [query, setQuery] = useState("");
  const [moving, setMoving] = useState<{ id: string; name: string; status: PipelineStatus } | null>(null);
  const [, start] = useTransition();
  const byStage = vue === "etapes";
  const byTier = vue === "frises";
  const byCarousel = vue === "carrousel";
  const todoOnly = only === "a-traiter";

  const owners = [...new Map(clients.flatMap((c) => (c.owner ? [[c.owner.id, c.owner.name] as const] : []))).entries()];
  const needle = query.trim().toLowerCase();
  const shown = clients.filter(
    (c) => (!who || c.owner?.id === who) && (!todoOnly || c.alert) && (!needle || c.name.toLowerCase().includes(needle) || c.contact?.name.toLowerCase().includes(needle))
  );
  const inCycle = shown.filter((c) => c.status !== "DEPLOYMENT" && c.status !== "STANDBY" && c.status !== "DORMANT");
  const deployed = shown.filter((c) => c.status === "DEPLOYMENT");
  const standby = shown.filter((c) => c.status === "STANDBY");
  const dormant = shown.filter((c) => c.status === "DORMANT");
  const groups: (Tier | null)[] = [...TIERS, ...(inCycle.some((c) => !c.tier) ? [null] : [])];
  const inTier = (t: Tier | null) => inCycle.filter((c) => c.tier === t);

  const todo = shown.filter((c) => c.alert);
  const late = todo.filter((c) => c.alert!.level === "late").length;
  const todayCount = todo.filter((c) => c.alert!.level === "today").length;
  const watching = todo.length - late - todayCount;
  const week = shown.filter((c) => c.milestone?.thisWeek).sort((a, b) => a.milestone!.at - b.milestone!.at);
  const signed = deployed.reduce((n, c) => n + (c.price ?? 0), 0);
  const potential = inCycle.reduce((n, c) => n + (c.price ?? 0), 0);
  const count = (...statuses: PipelineStatus[]) => inCycle.filter((c) => statuses.includes(c.status)).length;

  function move(id: string, status: PipelineStatus) {
    const c = clients.find((x) => x.id === id);
    if (!c || c.status === status) return;
    if (needsStatusDialog(status)) setMoving({ id, name: c.name, status });
    else start(() => updateCompanyStatus(id, status));
  }

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={pageTitle}>Clients</h1>
        <nav aria-label="Vue" className="inline-flex gap-1 rounded-xl border border-black/10 bg-slate-50 p-1 text-sm font-semibold" data-testid="clients-view">
          {[
            { key: null, label: "Par statut" },
            { key: "carrousel", label: "Carrousel" },
            { key: "frises", label: "Frises par Tier" },
            { key: "etapes", label: "Colonnes" },
          ].map((v) => {
            const on = v.key === "etapes" ? byStage : v.key === "frises" ? byTier : v.key === "carrousel" ? byCarousel : !byStage && !byTier && !byCarousel;
            return (
              <button key={v.label} type="button" onClick={() => setVue(v.key)} aria-pressed={on} className={`rounded-lg px-3 py-1.5 ${on ? "bg-brand text-on-brand" : "text-slate-600 hover:text-slate-900"}`}>
                {v.label}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="En cours" value={inCycle.length} hint={`${count("DEMO_SCHEDULED", "AWAITING_TEST")} démo · ${count("TESTING")} test · ${count("PILOT_1", "PILOT_2", "AWAITING_PRODUCTION")} pilote`} testId="tile-cycle" />
        <Tile
          label="À traiter"
          value={todo.length}
          hint={[late && `${late} en retard`, todayCount && `${todayCount} aujourd'hui`, watching && `${watching} à surveiller`].filter(Boolean).join(" · ") || "Tout suit son cours"}
          tone={late ? "text-red-600" : ""}
          onClick={() => setOnly(todoOnly ? null : "a-traiter")}
          on={todoOnly}
          testId="tile-todo"
        />
        <Tile label="Sous 7 jours" value={week.length} hint={week[0] ? `Prochain : ${week[0].name}` : "Aucun jalon"} testId="tile-week" />
        {canEdit ? (
          <Tile label="Revenu mensuel" value={euros(signed)} hint={`${plural(deployed.length, "déployé")}${potential ? ` · ${euros(potential)} en cycle` : ""}`} testId="tile-revenue" />
        ) : (
          <Tile label="Déployés" value={deployed.length} hint={`${standby.length} chaud${standby.length > 1 ? "s" : ""} à recontacter · ${dormant.length} en veille`} testId="tile-deployed" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 basis-full sm:max-w-xs sm:flex-1 sm:basis-auto">
          <span className="sr-only">Chercher un client</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Client ou contact…" className={`${field} w-full pl-9`} data-testid="clients-search" data-page-search />
        </label>
        {owners.length > 1 && (
          <select aria-label="Responsable" value={who ?? ""} onChange={(e) => setWho(e.target.value || null)} className={field} data-testid="clients-owner">
            <option value="">Tous les responsables</option>
            {owners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        {(needle || who || todoOnly) && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setWho(null);
              setOnly(null);
            }}
            className="px-2 text-sm font-semibold text-slate-500 hover:text-slate-900"
          >
            Effacer
          </button>
        )}
      </div>

      {clients.length === 0 ? (
        <p className={`${card} p-8 text-center text-slate-500`}>Aucun client en suivi pour l&apos;instant.</p>
      ) : shown.length === 0 ? (
        <p className={`${card} p-8 text-center text-slate-500`}>Aucun client pour ces filtres.</p>
      ) : byStage ? (
        <StageBoard clients={shown} onMove={move} />
      ) : byCarousel ? (
        <StatusCarousel clients={shown} />
      ) : !byTier ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
          <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-20 xl:order-2 xl:max-h-[calc(100dvh-6rem)] xl:self-start xl:overflow-y-auto">
            <TodoCard clients={todo} />
            <div className="hidden xl:block">
              <UpcomingCard clients={shown} />
            </div>
          </aside>
          <div className="flex min-w-0 flex-col gap-3" data-testid="clients-by-status">
            {STATUS_SECTIONS.map(({ status, hint }) => (
              <StatusSection key={status} status={status} hint={hint} clients={shown.filter((c) => c.status === status)} />
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
          <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-20 xl:order-2 xl:max-h-[calc(100dvh-6rem)] xl:self-start xl:overflow-y-auto">
            <TodoCard clients={todo} />
            <div className="hidden xl:block">
              <UpcomingCard clients={shown} />
            </div>
          </aside>
          <div className="flex min-w-0 flex-col gap-4">
            {groups.map((t) => (
              <TierSection key={t ?? "none"} tier={t} clients={inTier(t)} />
            ))}
            <CompactGroup title="Déployés" hint={canEdit && signed ? `${euros(signed)}/mois` : undefined} clients={deployed} testId="clients-deployed" showPrice={canEdit} />
            <CompactGroup title="Chaud à recontacter" clients={standby} testId="clients-standby" showPrice={canEdit} />
            <CompactGroup title="En veille" clients={dormant} testId="clients-dormant" showPrice={canEdit} />
            <div className="xl:hidden">
              <UpcomingCard clients={shown} />
            </div>
          </div>
        </div>
      )}

      {moving && <StatusChangeDialog companyId={moving.id} companyName={moving.name} status={moving.status} onClose={() => setMoving(null)} />}
    </div>
  );
}
