"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import type { MarketData, MarketRow } from "@/lib/market";
import { CHANNELS, NO_VALUE, PERIODS, STAGES, type PeriodKey } from "@/lib/marketShared";
import { companyCmsLabels } from "@/lib/labels";
import { TIERS, TIER_LABELS, TIER_NAMES } from "@/lib/tierRules";
import { card, field, fieldLabel } from "@/lib/ui";
import { BarList, ChartCard, Columns, DataTable, Funnel, Heatmap, Legend, Line, StackBars, Toggle, fmt, pct, type Series } from "@/components/MarketCharts";

/** Pilotage › Marché : filtres (période, secteur, Tier, plateforme, commercial), ce qu'il faut retenir, chiffres clés et graphiques. */

export type MarketFilterValues = { period: PeriodKey; sector?: string; tier?: string; cms?: string; owner?: string };

const CHANNEL_SERIES: Series[] = CHANNELS.map((c, i) => ({ key: c.key, label: c.label, color: `var(--viz-ch-${i + 1})` }));
const STAGE_COLORS: Record<string, string> = {
  UNTOUCHED: "var(--viz-untouched)",
  PROSPECTING: "var(--viz-st-1)",
  INTERESTED: "var(--viz-st-2)",
  DEMO: "var(--viz-st-3)",
  TRIAL: "var(--viz-st-4)",
  CLIENT: "var(--viz-st-5)",
  LOST: "var(--viz-lost)",
};
const STAGE_SERIES: Series[] = STAGES.map((s) => ({ key: s.key, label: s.label, color: STAGE_COLORS[s.key] }));
const stageValues = (r: MarketRow) => STAGES.map((s) => r.stages[s.key]);
const rate = (a: number, b: number) => (b ? a / b : 0);
const day = (key: string) => new Date(`${key}T12:00:00`);
const short = (key: string) => format(day(key), "d MMM", { locale: fr });
/** « 1 démo », « 3 démos » (0 et 1 au singulier). */
const nb = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n > 1 ? many : one}`;

export function MarketView({ data, filters }: { data: MarketData; filters: MarketFilterValues }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (patch: Partial<MarketFilterValues>) => {
    const next = { ...filters, ...patch };
    const qs = new URLSearchParams();
    if (next.period !== "30j") qs.set("p", next.period);
    if (next.sector) qs.set("secteur", next.sector);
    if (next.tier) qs.set("tier", next.tier);
    if (next.cms) qs.set("cms", next.cms);
    if (next.owner) qs.set("commercial", next.owner);
    startTransition(() => router.push(`/marche${qs.size ? `?${qs}` : ""}`, { scroll: false }));
  };
  const pickSector = (key: string) => go({ sector: filters.sector === key ? undefined : key });
  const filtered = !!(filters.sector || filters.tier || filters.cms || filters.owner);

  const p = data.period;
  const bucketLabel = (key: string) => (p.weekly ? `sem. du ${short(key)}` : format(day(key), "EEEE d MMMM", { locale: fr }));
  const points = data.series.map((s) => ({ key: s.key, label: short(s.key), long: bucketLabel(s.key) }));

  return (
    <div className="flex flex-col gap-5">
      {/* Filtres : une seule rangée, au-dessus de tout ce qu'ils filtrent. */}
      <div className={`${card} flex flex-col gap-3 p-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Période" className="flex flex-wrap rounded-lg bg-slate-100 p-0.5 text-sm">
            {PERIODS.map((o) => (
              <button
                key={o.key}
                type="button"
                aria-pressed={o.key === filters.period}
                onClick={() => go({ period: o.key })}
                className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${o.key === filters.period ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">
            du {format(day(p.fromKey), "d MMMM", { locale: fr })} au {format(day(p.toKey), "d MMMM yyyy", { locale: fr })} · comparé au {short(p.prevFromKey)} – {short(p.prevToKey)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
          <Select label="Secteur" value={filters.sector} onChange={(v) => go({ sector: v })} options={data.sectorOptions.map((s) => ({ value: s, label: s }))} />
          <Select
            label="Tier"
            value={filters.tier}
            onChange={(v) => go({ tier: v })}
            options={[...TIERS.map((t) => ({ value: t, label: `${TIER_NAMES[t]} · ${TIER_LABELS[t]}` })), { value: NO_VALUE, label: "Sans Tier" }]}
          />
          <Select
            label="Plateforme"
            value={filters.cms}
            onChange={(v) => go({ cms: v })}
            options={[...Object.entries(companyCmsLabels).map(([value, label]) => ({ value, label })), { value: NO_VALUE, label: "Non renseignée" }]}
          />
          <Select label="Commercial" value={filters.owner} onChange={(v) => go({ owner: v })} options={data.users.map((u) => ({ value: u.id, label: u.label }))} />
          {filtered && (
            <button type="button" onClick={() => go({ sector: undefined, tier: undefined, cms: undefined, owner: undefined })} className="h-9 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900">
              Tout effacer
            </button>
          )}
        </div>
      </div>

      {/* Pendant le chargement, la page garde ses graphiques, estompés. */}
      <div className={`flex flex-col gap-5 transition-opacity ${pending ? "pointer-events-none opacity-50" : ""}`} aria-busy={pending}>
        <Insights data={data} onSector={pickSector} />
        <Kpis data={data} />

        <SectorCoverage data={data} onPick={pickSector} picked={filters.sector} />

        <div className="grid gap-5 xl:grid-cols-3">
          <ChartCard
            className="xl:col-span-2"
            title={`Actions ${p.weekly ? "par semaine" : "par jour"}`}
            sub={`${fmt(data.all.actions)} actions faites : appels, mails, messages LinkedIn et WhatsApp.`}
            legend={<Legend series={CHANNEL_SERIES} />}
            table={
              <DataTable
                head={[p.weekly ? "Semaine" : "Jour", ...CHANNELS.map((c) => c.label), "Joints", "Réponses", "Démos"]}
                rows={data.series.map((s, i) => [points[i].long, ...CHANNELS.map((c) => s.channels[c.key]), s.reached, s.replies, s.demos])}
              />
            }
          >
            <Columns
              unit="actions"
              series={CHANNEL_SERIES}
              points={data.series.map((s, i) => ({
                ...points[i],
                values: CHANNELS.map((c) => s.channels[c.key]),
                extra: [
                  { label: "personnes jointes", value: fmt(s.reached) },
                  { label: "réponses", value: fmt(s.replies) },
                  { label: "démos planifiées", value: fmt(s.demos) },
                ],
              }))}
            />
          </ChartCard>
          <ChartCard
            title="Entonnoir de la période"
            sub="Fiches arrivées à chaque étape pendant la période, et part de l'étape d'avant."
            table={<DataTable head={["Étape", "Fiches"]} rows={data.funnel.map((s) => [s.label, s.n])} />}
          >
            <Funnel steps={data.funnel} color="var(--viz-st-3)" />
          </ChartCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <ChartCard
            title="Part du marché contactée"
            sub={`De ${pct(data.coverageStart, 1)} à ${pct(data.coverage, 1)} : ${nb(data.all.firstTouch, "fiche contactée", "fiches contactées")} pour la première fois.`}
            table={<DataTable head={[p.weekly ? "Semaine" : "Jour", "Couverture", "Premières prises de contact"]} rows={data.series.map((s, i) => [points[i].long, pct(s.coverage, 1), s.firstTouch])} />}
          >
            <Line label="Part du marché contactée" color="var(--viz-st-3)" points={data.series.map((s, i) => ({ ...points[i], value: s.coverage }))} />
          </ChartCard>
          <ChartCard
            title="Réponses et démos"
            sub={`${nb(data.all.replies, "réponse")} et ${nb(data.all.demos, "démo planifiée", "démos planifiées")} sur la période.`}
            legend={<Legend series={[{ key: "r", label: "Réponses", color: "var(--viz-ch-3)" }, { key: "d", label: "Démos planifiées", color: "var(--viz-ch-2)" }]} />}
            table={<DataTable head={[p.weekly ? "Semaine" : "Jour", "Réponses", "Démos"]} rows={data.series.map((s, i) => [points[i].long, s.replies, s.demos])} />}
          >
            <Columns
              grouped
              height={160}
              series={[
                { key: "r", label: "réponses", color: "var(--viz-ch-3)" },
                { key: "d", label: "démos planifiées", color: "var(--viz-ch-2)" },
              ]}
              points={data.series.map((s, i) => ({ ...points[i], values: [s.replies, s.demos] }))}
            />
          </ChartCard>
        </div>

        <SectorTable rows={data.sectors} onPick={pickSector} picked={filters.sector} />

        <div className="grid gap-5 xl:grid-cols-3">
          <CallSlots data={data} />
          <ChartCard
            title="Résultats des appels"
            sub={`${fmt(data.all.calls)} appels, ${pct(rate(data.all.reached, data.all.calls))} de personnes jointes.`}
            table={<DataTable head={["Résultat", "Appels"]} rows={data.callOutcomes.map((o) => [o.label, o.n])} />}
          >
            <BarList items={data.callOutcomes} color="var(--viz-ch-1)" unit="appels" />
          </ChartCard>
        </div>

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <ChartCard
            title="Par Tier"
            sub="Avancement des fiches de chaque Tier."
            legend={<Legend series={STAGE_SERIES} />}
            table={<DataTable head={["Tier", "Fiches", "Contactées", "Actions", "Démos"]} rows={data.tiers.map((r) => [r.label, r.total, pct(rate(r.touched, r.total)), r.actions, r.demos])} />}
          >
            <StackBars
              share
              series={STAGE_SERIES}
              onPick={(k) => go({ tier: filters.tier === k ? undefined : k })}
              picked={filters.tier}
              rows={data.tiers.map((r) => ({ key: r.key, label: r.label, hint: r.hint, values: stageValues(r), aside: pct(rate(r.touched, r.total)), asideTip: `${pct(rate(r.touched, r.total))} contactées · ${nb(r.actions, "action")} · ${nb(r.demos, "démo")} sur la période` }))}
            />
          </ChartCard>
          <ChartCard
            title="Par plateforme"
            sub="Avancement des fiches de chaque plateforme e-commerce."
            legend={<Legend series={STAGE_SERIES} />}
            table={<DataTable head={["Plateforme", "Fiches", "Contactées", "Actions", "Démos"]} rows={data.platforms.map((r) => [r.label, r.total, pct(rate(r.touched, r.total)), r.actions, r.demos])} />}
          >
            <StackBars
              share
              series={STAGE_SERIES}
              onPick={(k) => go({ cms: filters.cms === k ? undefined : k })}
              picked={filters.cms}
              rows={data.platforms.map((r) => ({ key: r.key, label: r.label, values: stageValues(r), aside: pct(rate(r.touched, r.total)), asideTip: `${nb(r.total, "fiche")} · ${nb(r.actions, "action")} · ${nb(r.demos, "démo")} sur la période` }))}
            />
          </ChartCard>
          <ChartCard
            title="Motifs de refus"
            sub={`${fmt(data.refusals.reduce((a, r) => a + r.n, 0))} « Pas intéressé » sur la période.`}
            table={<DataTable head={["Motif", "Refus"]} rows={data.refusals.map((r) => [r.label, r.n])} />}
          >
            <BarList items={data.refusals} color="var(--viz-ch-2)" unit="refus" />
          </ChartCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <ChartCard
            title="Par commercial"
            sub="Actions de chacun sur la période, par canal ; à droite, ses démos planifiées."
            legend={<Legend series={CHANNEL_SERIES} />}
            table={<DataTable head={["Commercial", ...CHANNELS.map((c) => c.label), "Joints", "Démos"]} rows={data.people.map((u) => [u.label, ...CHANNELS.map((c) => u.channels[c.key]), u.reached, u.demos])} />}
          >
            <StackBars
              unit="actions"
              series={CHANNEL_SERIES}
              onPick={(k) => k && go({ owner: filters.owner === k ? undefined : k })}
              picked={filters.owner}
              rows={data.people.map((u) => ({ key: u.id, label: u.label, values: CHANNELS.map((c) => u.channels[c.key]), aside: nb(u.demos, "démo"), asideTip: `${nb(u.reached, "personne jointe", "personnes jointes")} · ${nb(u.demos, "démo planifiée", "démos planifiées")}` }))}
            />
          </ChartCard>
          <ChartCard
            title="Résultats des mails et messages"
            sub="Mails, LinkedIn et WhatsApp faits sur la période, par résultat noté."
            table={<DataTable head={["Résultat", "Messages"]} rows={data.messageOutcomes.map((o) => [o.label, o.n])} />}
          >
            <BarList items={data.messageOutcomes} color="var(--viz-ch-2)" unit="messages" />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}

// ---------- Filtres ----------

function Select({ label, value, options, onChange }: { label: string; value?: string; options: { value: string; label: string }[]; onChange: (v: string | undefined) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={fieldLabel}>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} className={`${field} min-w-0 sm:w-48 ${value ? "border-blue-600 font-semibold" : ""}`}>
        <option value="">Tous</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------- Ce qu'il faut retenir ----------

const TONES = {
  up: { icon: "▲", cls: "text-[color:var(--viz-good)]", label: "En progrès" },
  down: { icon: "▼", cls: "text-[color:var(--viz-bad)]", label: "En recul" },
  warning: { icon: "!", cls: "text-amber-600", label: "À surveiller" },
  info: { icon: "i", cls: "text-blue-600", label: "À savoir" },
} as const;

function Insights({ data, onSector }: { data: MarketData; onSector: (s: string) => void }) {
  if (!data.insights.length) return null;
  return (
    <section aria-label="Ce qu'il faut retenir" className="viz grid gap-2 md:grid-cols-2 xl:grid-cols-3">
      {data.insights.map((it) => {
        const tone = TONES[it.tone];
        const body = (
          <>
            <span aria-label={tone.label} title={tone.label} className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold ${tone.cls}`}>
              {tone.icon}
            </span>
            <span className="text-sm text-slate-700">{it.text}</span>
          </>
        );
        return it.sector ? (
          <button key={it.text} type="button" onClick={() => onSector(it.sector!)} className={`${card} flex items-start gap-2.5 p-3 text-left transition-colors hover:border-slate-300`} title={`Voir seulement : ${it.sector}`}>
            {body}
          </button>
        ) : (
          <div key={it.text} className={`${card} flex items-start gap-2.5 p-3`}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

// ---------- Chiffres clés ----------

function Delta({ now, before, points = false }: { now: number; before: number; points?: boolean }) {
  if (!before && !now) return <span className="text-xs text-slate-400">Rien sur la période précédente</span>;
  const diff = points ? (now - before) * 100 : before ? (now - before) / before : 1;
  const up = diff >= 0;
  const text = points ? `${up ? "+" : "−"}${Math.abs(diff).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} pt` : before ? `${up ? "+" : "−"}${pct(Math.abs(diff))}` : "nouveau";
  return (
    <span className="flex items-center gap-1 text-xs">
      <span className={`font-semibold ${up ? "text-[color:var(--viz-good)]" : "text-[color:var(--viz-bad)]"}`}>
        <span aria-hidden>{up ? "▲" : "▼"}</span> {text}
      </span>
      <span className="text-slate-500">{points ? "sur la période" : `vs ${fmt(before)} avant`}</span>
    </span>
  );
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  if (values.length < 2) return null;
  const d = values.map((v, i) => `${i ? "L" : "M"}${(i / (values.length - 1)) * 100},${28 - (v / max) * 26}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-7 w-full" aria-hidden>
      <path d={d} fill="none" stroke="var(--viz-st-3)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function Kpis({ data }: { data: MarketData }) {
  const s = data.series;
  const tiles = [
    { label: "Actions", now: data.all.actions, before: data.prev.actions, spark: s.map((x) => CHANNELS.reduce((a, c) => a + x.channels[c.key], 0)), note: "Appels, mails, LinkedIn, WhatsApp" },
    { label: "Personnes jointes", now: data.all.reached, before: data.prev.reached, spark: s.map((x) => x.reached), note: `${pct(rate(data.all.reached, data.all.calls))} des ${fmt(data.all.calls)} appels` },
    { label: "Réponses", now: data.all.replies, before: data.prev.replies, spark: s.map((x) => x.replies), note: "Mails, LinkedIn et WhatsApp" },
    { label: "Démos planifiées", now: data.all.demos, before: data.prev.demos, spark: s.map((x) => x.demos), note: data.all.demos ? `1 pour ${fmt(data.all.actions / data.all.demos)} actions` : "Aucune sur la période" },
  ];
  return (
    <section aria-label="Chiffres clés" className="viz grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <div className={`${card} flex flex-col gap-2 p-4 sm:col-span-2`}>
        <span className={fieldLabel}>Marché contacté</span>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-4xl font-semibold text-slate-900">{pct(data.coverage)}</span>
          <span className="text-sm text-slate-500">
            {fmt(data.all.touched)} fiches sur {fmt(data.all.total)}
          </span>
        </div>
        <div className="flex h-2.5 gap-[2px]" title={`${pct(data.coverageStart, 1)} au début de la période, ${pct(data.coverage, 1)} aujourd'hui`}>
          <div className="rounded-l-[4px]" style={{ flexGrow: data.coverageStart, background: "var(--viz-st-3)" }} />
          {data.coverage > data.coverageStart && <div style={{ flexGrow: data.coverage - data.coverageStart, background: "var(--viz-st-1)" }} />}
          <div className="rounded-r-[4px]" style={{ flexGrow: Math.max(0, 1 - data.coverage), background: "var(--viz-untouched)" }} />
        </div>
        <Delta now={data.coverage} before={data.coverageStart} points />
        <p className="text-xs text-slate-500">
          <span className="font-semibold text-slate-900">{fmt(data.all.firstTouch)}</span> fiches contactées pour la première fois ({fmt(data.prev.firstTouch)} la période
          précédente), {fmt(data.created)} ajoutées au CRM.
        </p>
      </div>
      {tiles.map((t) => (
        <div key={t.label} className={`${card} flex flex-col gap-1 p-4`}>
          <span className={fieldLabel}>{t.label}</span>
          <span className="text-2xl font-semibold text-slate-900">{fmt(t.now)}</span>
          <Delta now={t.now} before={t.before} />
          <span className="text-xs text-slate-500">{t.note}</span>
          <div className="mt-auto pt-1">
            <Spark values={t.spark} />
          </div>
        </div>
      ))}
    </section>
  );
}

// ---------- Couverture par secteur ----------

function SectorCoverage({ data, onPick, picked }: { data: MarketData; onPick: (k: string) => void; picked?: string }) {
  const [share, setShare] = useState(false);
  return (
    <ChartCard
      id="couverture"
      title="Couverture du marché par secteur"
      sub={`Où en est chaque fiche aujourd'hui : ${fmt(data.all.total)} fiches, ${pct(data.coverage)} déjà contactées. Clique un secteur pour ne voir que lui.`}
      legend={<Legend series={STAGE_SERIES} />}
      actions={<Toggle label="Échelle" value={share ? "s" : "n"} options={[{ key: "n", label: "Nombre" }, { key: "s", label: "Part" }]} onChange={(v) => setShare(v === "s")} />}
      table={
        <DataTable
          head={["Secteur", "Fiches", ...STAGES.map((s) => s.label), "Contactées"]}
          rows={data.sectors.map((r) => [r.label, r.total, ...stageValues(r), pct(rate(r.touched, r.total))])}
        />
      }
    >
      <StackBars
        share={share}
        series={STAGE_SERIES}
        onPick={onPick}
        picked={picked}
        rows={data.sectors.map((r) => ({
          key: r.key,
          label: r.label,
          values: stageValues(r),
          aside: (
            <span>
              <span className="font-semibold text-slate-900">{pct(rate(r.touched, r.total))}</span> de {fmt(r.total)}
            </span>
          ),
          asideTip: `${nb(r.stages.UNTOUCHED, "jamais contactée", "jamais contactées")} · ${nb(r.actions, "action")} et ${nb(r.demos, "démo")} sur la période`,
        }))}
      />
    </ChartCard>
  );
}

// ---------- Tableau des secteurs ----------

type SortKey = "label" | "total" | "coverage" | "untouched" | "actions" | "trend" | "reach" | "replies" | "demos" | "yield";
const COLUMNS: { key: SortKey; label: string; hint: string }[] = [
  { key: "label", label: "Secteur", hint: "Clique un secteur pour ne voir que lui" },
  { key: "total", label: "Fiches", hint: "Fiches du marché (hors « Peu »)" },
  { key: "coverage", label: "Contactées", hint: "Part des fiches déjà contactées au moins une fois" },
  { key: "untouched", label: "Réservoir", hint: "Fiches jamais contactées" },
  { key: "actions", label: "Actions", hint: "Actions faites sur la période" },
  { key: "trend", label: "Évolution", hint: "Actions par rapport à la période précédente" },
  { key: "reach", label: "Joints", hint: "Part des appels où la personne a été jointe" },
  { key: "replies", label: "Réponses", hint: "Réponses reçues sur la période" },
  { key: "demos", label: "Démos", hint: "Démos planifiées sur la période" },
  { key: "yield", label: "Actions / démo", hint: "Actions nécessaires pour une démo (plus c'est bas, mieux c'est)" },
];

function SectorTable({ rows, onPick, picked }: { rows: MarketRow[]; onPick: (k: string) => void; picked?: string }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "total", desc: true });
  const value = (r: MarketRow, k: SortKey): number | string => {
    switch (k) {
      case "label": return r.label;
      case "total": return r.total;
      case "coverage": return rate(r.touched, r.total);
      case "untouched": return r.stages.UNTOUCHED;
      case "actions": return r.actions;
      case "trend": return r.actionsPrev ? (r.actions - r.actionsPrev) / r.actionsPrev : r.actions ? 1 : 0;
      case "reach": return rate(r.reached, r.calls);
      case "replies": return r.replies;
      case "demos": return r.demos;
      case "yield": return r.demos ? r.actions / r.demos : Infinity;
    }
  };
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [value(a, sort.key), value(b, sort.key)];
    const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
    return sort.desc ? -c : c;
  });
  const maxActions = Math.max(1, ...rows.map((r) => r.actions));
  return (
    <section aria-label="Secteurs en détail" className={`${card} viz flex flex-col gap-3 p-4`}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Secteurs en détail</h2>
        <p className="mt-0.5 text-xs text-slate-500">Toutes les mesures de chaque secteur ; clique un en-tête pour trier, un secteur pour ne voir que lui.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              {COLUMNS.map((c, i) => (
                <th key={c.key} className={`whitespace-nowrap pb-2 pr-3 font-semibold ${i ? "text-right" : "text-left"}`} aria-sort={sort.key === c.key ? (sort.desc ? "descending" : "ascending") : undefined}>
                  <button
                    type="button"
                    title={c.hint}
                    onClick={() => setSort((s) => ({ key: c.key, desc: s.key === c.key ? !s.desc : c.key !== "label" && c.key !== "yield" }))}
                    className={`inline-flex items-center gap-1 hover:text-slate-900 ${sort.key === c.key ? "text-slate-900" : ""}`}
                  >
                    {c.label}
                    <span aria-hidden className="w-2">{sort.key === c.key ? (sort.desc ? "↓" : "↑") : ""}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const coverage = rate(r.touched, r.total);
              const trend = r.actionsPrev ? (r.actions - r.actionsPrev) / r.actionsPrev : null;
              return (
                <tr key={r.key} className={`border-t border-slate-100 ${picked === r.key ? "bg-slate-100" : "hover:bg-slate-50"}`}>
                  <td className="py-2 pr-3">
                    <button type="button" onClick={() => onPick(r.key)} className="whitespace-nowrap text-left font-semibold text-slate-900 hover:underline">
                      {r.label}
                    </button>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{fmt(r.total)}</td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden h-1.5 w-16 gap-[2px] sm:flex" aria-hidden>
                        <div className="rounded-l-[4px]" style={{ flexGrow: coverage, background: "var(--viz-st-3)" }} />
                        <div className="rounded-r-[4px]" style={{ flexGrow: 1 - coverage, background: "var(--viz-untouched)" }} />
                      </div>
                      <span className="w-12 whitespace-nowrap text-right tabular-nums text-slate-900">{pct(coverage)}</span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{fmt(r.stages.UNTOUCHED)}</td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden h-1.5 w-16 sm:block" aria-hidden>
                        <div className="h-full rounded-[4px]" style={{ width: `${(r.actions / maxActions) * 100}%`, background: "var(--viz-ch-1)" }} />
                      </div>
                      <span className="w-12 whitespace-nowrap text-right tabular-nums text-slate-900">{fmt(r.actions)}</span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right text-xs tabular-nums">
                    {trend === null ? (
                      <span className="text-slate-400">{r.actions ? "nouveau" : "—"}</span>
                    ) : (
                      <span className={trend >= 0 ? "text-[color:var(--viz-good)]" : "text-[color:var(--viz-bad)]"}>
                        {trend >= 0 ? "▲ +" : "▼ −"}
                        {pct(Math.abs(trend))}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700" title={`${fmt(r.reached)} joints sur ${fmt(r.calls)} appels`}>
                    {r.calls ? pct(rate(r.reached, r.calls)) : "—"}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{fmt(r.replies)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold text-slate-900">{fmt(r.demos)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{r.demos ? fmt(r.actions / r.demos) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------- Créneaux d'appel ----------

function CallSlots({ data }: { data: MarketData }) {
  const [metric, setMetric] = useState<"rate" | "calls">("rate");
  const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  return (
    <ChartCard
      className="xl:col-span-2"
      title="Meilleurs créneaux d'appel"
      sub="Jour et heure (Paris) des appels de la période ; plus la case est marquée, plus on joint de monde (ou plus on appelle, en « Volume »)."
      actions={<Toggle label="Mesure" value={metric} onChange={setMetric} options={[{ key: "rate", label: "Joints" }, { key: "calls", label: "Volume" }]} />}
      table={
        <DataTable
          head={["Créneau", "Appels", "Joints", "Taux"]}
          rows={data.heat.flatMap((hours, d) => hours.map((c, h) => ({ c, d, h }))).filter((x) => x.c.calls).map((x) => [`${DAYS[x.d]} ${x.h} h`, x.c.calls, x.c.reached, x.c.calls >= 3 ? pct(x.c.reached / x.c.calls) : "—"])}
        />
      }
    >
      <Heatmap cells={data.heat} metric={metric} />
    </ChartCard>
  );
}

