import Link from "next/link";
import { redirect } from "next/navigation";
import { addWeeks, format, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { weekOf, weeklyReview, type Funnel, type PersonWeek } from "@/lib/weekly";
import { REFUSAL_REASONS } from "@/lib/outcomes";
import { TIERS, TIER_COLORS, TIER_LABELS, TIER_NAMES } from "@/lib/tierRules";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { PRE_DEMO_STATUSES } from "@/lib/labels";
import { setDemoTarget } from "@/app/actions";
import { autoSequenceStats } from "@/lib/autoSequence";
import { btn, card, field, pageTitle } from "@/lib/ui";
import { SpaceNav } from "@/components/SpaceNav";

export const metadata = { title: "Activité" };

export const dynamic = "force-dynamic";

const pct = (n: number) => `${Math.round(n * 100)} %`;
const n = (v: number) => v.toLocaleString("fr-FR");

function Bar({ value, target }: { value: number; target: number }) {
  const ratio = target > 0 ? Math.min(1, value / target) : 0;
  const tone = ratio >= 1 ? "bg-emerald-500" : ratio >= 0.6 ? "bg-blue-600" : "bg-amber-500";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
    </div>
  );
}

function Metric({ label, value, target, before }: { label: string; value: number; target: number; before: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        <span className="text-xs text-slate-400" title="Semaine précédente">sem. préc. {n(before)}</span>
      </div>
      <p className="text-xl font-semibold tabular-nums text-slate-900">
        {n(value)}
        <span className="text-sm font-normal text-slate-400"> / {n(target)}</span>
      </p>
      <Bar value={value} target={target} />
    </div>
  );
}

function Rate({ label, value, real }: { label: string; value: number; real: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="text-slate-600">{label}</span>
      <span className={`font-semibold tabular-nums ${real ? "text-slate-900" : "text-slate-400"}`} title={real ? "Taux réel des 4 semaines précédentes" : "Pas encore assez d'historique : taux par défaut"}>
        {pct(value)}
        {!real && " *"}
      </span>
    </div>
  );
}

function Refusals({ f, title }: { f: Funnel; title: string }) {
  const total = Object.values(f.refusals).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title} · {n(total)} refus
      </p>
      {total === 0 ? (
        <p className="text-sm text-slate-400">Aucun refus noté.</p>
      ) : (
        REFUSAL_REASONS.map((r) => {
          const v = f.refusals[r.key] ?? 0;
          if (!v) return null;
          return (
            <div key={r.key} className="flex items-center gap-3 text-sm">
              <span className="w-36 shrink-0 text-slate-700">{r.label}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-red-400" style={{ width: `${Math.round((v / total) * 100)}%` }} />
              </div>
              <span className="w-16 shrink-0 text-right tabular-nums text-slate-600">
                {v} · {pct(v / total)}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}

function PersonCard({ p, isAdmin, current }: { p: PersonWeek; isAdmin: boolean; current: boolean }) {
  const o = p.objectives;
  return (
    <section className={`${card} flex flex-col gap-5 p-5`} data-testid="week-person" data-user={p.userId}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{p.name}</h2>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-500">Démos</span>
          <span className="text-2xl font-semibold tabular-nums text-slate-900" data-testid="week-demos">
            {p.week.demos}
            <span className="text-base font-normal text-slate-400"> / {o.demos}</span>
          </span>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
        <Metric label="Appels" value={p.week.calls} target={o.calls} before={p.previous.calls} />
        <Metric label="Décrochés" value={p.week.reached} target={o.reached} before={p.previous.reached} />
        <Metric label="Mails" value={p.week.mails} target={o.mails} before={p.previous.mails} />
        <Metric label="Réponses" value={p.week.replies} target={o.replies} before={p.previous.replies} />
      </div>

      {current && p.today.calls + p.today.mails > 0 && (
        <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-slate-900" data-testid="week-today">
          <strong>Aujourd&apos;hui :</strong> {p.today.callsDone} / {p.today.calls} appels · {p.today.mailsDone} / {p.today.mails} mails
        </p>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Taux des 4 semaines précédentes</p>
          <Rate label="Appels décrochés" value={p.rates.reach} real={p.realRates.reach} />
          <Rate label="Démo par conversation" value={p.rates.callDemo} real={p.realRates.callDemo} />
          <Rate label="Réponses aux mails" value={p.rates.reply} real={p.realRates.reply} />
          <Rate label="Démo par réponse" value={p.rates.mailDemo} real={p.realRates.mailDemo} />
          <p className="pt-1 text-xs text-slate-400">
            Objectif de démos : {o.override ? "fixé par un administrateur" : "moyenne des 4 semaines + 10 %"} ; le reste s&apos;en déduit avec ces taux.
            {Object.values(p.realRates).some((r) => !r) && " * taux par défaut, pas encore assez d'historique."}
          </p>
        </div>
        <Refusals f={p.week} title="Objections de la semaine" />
      </div>

      {p.insights.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-t border-slate-100 pt-4 text-sm text-slate-800" data-testid="week-insights">
          {p.insights.map((t) => (
            <li key={t} className="flex gap-2">
              <span aria-hidden className="text-amber-500">●</span>
              {t}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <form action={setDemoTarget.bind(null, p.userId)} className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-sm">
          <label htmlFor={`target-${p.userId}`} className="text-slate-600">
            Objectif de démos par semaine
          </label>
          <input id={`target-${p.userId}`} name="target" type="number" min={1} max={100} defaultValue={o.override ? o.demos : ""} placeholder={`auto (${o.demos})`} className={`${field} w-28`} />
          <button className={btn("secondary", "sm")}>Enregistrer</button>
          <span className="text-xs text-slate-400">Vide : calcul automatique</span>
        </form>
      )}
    </section>
  );
}

/** Suivi hebdomadaire de la prospection : objectifs organiques, entonnoir, taux, objections et conseils, par commercial. */
export default async function SemainePage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const parsed = sp.s && /^\d{4}-\d{2}-\d{2}$/.test(sp.s) ? new Date(`${sp.s}T12:00`) : new Date();
  const anchor = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const { start, end } = weekOf(anchor);
  const current = weekOf(new Date()).start.getTime() === start.getTime();
  const isAdmin = user.role !== "RESTRICTED";
  const people = isAdmin
    ? await prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, displayName: true } })
    : [{ id: user.uid, displayName: user.displayName }];
  const [review, tiers, auto] = await Promise.all([
    weeklyReview(people, anchor),
    prisma.company.groupBy({ by: ["tier"], where: { AND: [IN_PIPELINE, { status: { in: PRE_DEMO_STATUSES } }] }, _count: true }),
    autoSequenceStats(start),
  ]);
  // Les comptes sans aucune activité de prospection (sur 5 semaines) ne s'affichent pas.
  const active = review.filter((p) => p.userId === user.uid || p.history.calls + p.history.mails + p.week.calls + p.week.mails + p.week.demos + p.history.demos > 0);
  const team = active.reduce(
    (a, p) => ({ demos: a.demos + p.week.demos, target: a.target + p.objectives.demos, calls: a.calls + p.week.calls, mails: a.mails + p.week.mails }),
    { demos: 0, target: 0, calls: 0, mails: 0 }
  );
  const ymd = (d: Date) => format(d, "yyyy-MM-dd");

  return (
    <div className="flex flex-col gap-5">
      <SpaceNav space="pilotage" admin={isAdmin} />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Activité</h1>
          <p className="text-sm text-slate-500">
            Du {format(start, "EEEE d MMMM", { locale: fr })} au {format(end, "EEEE d MMMM", { locale: fr })}
            {current ? " · semaine en cours" : ""}
          </p>
        </div>
        <nav className="flex items-center gap-1" aria-label="Semaines">
          {isAdmin && (
            <Link href={`/semaine/rapport?s=${ymd(start)}`} className={`${btn("primary", "sm")} mr-2`} data-testid="week-report-link">
              Compte rendu de la semaine
            </Link>
          )}
          <Link href={`/semaine?s=${ymd(subWeeks(start, 1))}`} className={btn("secondary", "sm")}>
            ‹ Précédente
          </Link>
          {!current && (
            <Link href="/semaine" className={btn("ghost", "sm")}>
              Cette semaine
            </Link>
          )}
          {!current && (
            <Link href={`/semaine?s=${ymd(addWeeks(start, 1))}`} className={btn("secondary", "sm")}>
              Suivante ›
            </Link>
          )}
        </nav>
      </header>

      {isAdmin && active.length > 1 && (
        <section className={`${card} grid grid-cols-2 gap-4 p-5 md:grid-cols-4`} data-testid="week-team">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Démos de l&apos;équipe</p>
            <p className="text-2xl font-semibold tabular-nums">
              {team.demos}
              <span className="text-base font-normal text-slate-400"> / {team.target}</span>
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Appels</p>
            <p className="text-2xl font-semibold tabular-nums">{n(team.calls)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Mails</p>
            <p className="text-2xl font-semibold tabular-nums">{n(team.mails)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fiches à prospecter</p>
            <p className="mt-1 flex flex-wrap gap-1.5 text-sm">
              {TIERS.map((t) => (
                <span key={t} title={TIER_LABELS[t]} className={`rounded px-1.5 py-0.5 font-semibold ${TIER_COLORS[t]}`}>
                  {TIER_NAMES[t]} {n(tiers.find((x) => x.tier === t)?._count ?? 0)}
                </span>
              ))}
            </p>
            <p className="mt-1 text-xs text-slate-500" title="Séquence automatique des petits Shopify (Gestion › Cycle de vente)">
              Séquence auto : {auto.sent} mail(s), {auto.replies} réponse(s)
            </p>
          </div>
        </section>
      )}

      {active.map((p) => (
        <PersonCard key={p.userId} p={p} isAdmin={isAdmin} current={current} />
      ))}
      {!active.length && <p className="text-sm text-slate-500">Aucune activité de prospection sur les 5 dernières semaines.</p>}
    </div>
  );
}
