"use client";

import { useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { card, sectionTitle } from "@/lib/ui";

/**
 * Briques des graphiques de Pilotage › Marché, en HTML et SVG simples (sans bibliothèque) : barres empilées, colonnes dans le temps, courbe,
 * entonnoir, carte de chaleur, liste de barres. Chaque marque répond au survol et au clavier (infobulle), et chaque carte a sa vue en chiffres.
 * Couleurs : variables --viz-* (globals.css), validées en mode jour et nuit.
 */

export const fmt = (v: number) => Math.round(v).toLocaleString("fr-FR");
export const pct = (v: number, digits = 0) => `${(v * 100).toLocaleString("fr-FR", { maximumFractionDigits: digits })} %`;
export type Series = { key: string; label: string; color: string };

// ---------- Infobulle ----------

type TipRow = { label: string; value: string; color?: string; strong?: boolean };
type TipContent = { title: string; rows: TipRow[]; foot?: string };
type TipState = (TipContent & { x: number; y: number }) | null;
type TipEvent = PointerEvent<Element> | FocusEvent<Element>;

export function useTip() {
  const [tip, setTip] = useState<TipState>(null);
  const show = (e: TipEvent, content: TipContent) => {
    if ("clientX" in e) return setTip({ ...content, x: e.clientX, y: e.clientY });
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ ...content, x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  return { tip, show, hide: () => setTip(null) };
}

/** Infobulle qui suit le pointeur : la valeur d'abord (en gras), le libellé ensuite, une courte ligne de la couleur de la série. */
export function Tip({ tip }: { tip: TipState }) {
  if (!tip) return null;
  const right = typeof window !== "undefined" && tip.x > window.innerWidth - 280;
  const below = typeof window === "undefined" || tip.y < window.innerHeight - 220;
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-max max-w-[260px] rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200"
      style={{ left: right ? tip.x - 14 : tip.x + 14, top: below ? tip.y + 14 : tip.y - 14, transform: `translate(${right ? "-100%" : "0"}, ${below ? "0" : "-100%"})` }}
    >
      <p className="mb-1 font-semibold text-slate-900">{tip.title}</p>
      <ul className="flex flex-col gap-0.5">
        {tip.rows.map((r) => (
          <li key={r.label} className={`flex items-center gap-2 ${r.strong === false ? "opacity-60" : ""}`}>
            {r.color && <span aria-hidden className="h-[3px] w-3 shrink-0 rounded-full" style={{ background: r.color }} />}
            <span className="font-semibold tabular-nums text-slate-900">{r.value}</span>
            <span className="text-slate-500">{r.label}</span>
          </li>
        ))}
      </ul>
      {tip.foot && <p className="mt-1 max-w-[240px] text-slate-500">{tip.foot}</p>}
    </div>
  );
}

// ---------- Carte, légende, bascules ----------

export function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-slate-100 p-0.5 text-xs">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={o.key === value}
          onClick={() => onChange(o.key)}
          className={`rounded-md px-2 py-1 font-semibold transition-colors ${o.key === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Legend({ series, line = false }: { series: Series[]; line?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span aria-hidden className={line ? "h-[3px] w-3.5 rounded-full" : "h-2.5 w-2.5 rounded-[3px]"} style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** Carte d'un graphique : titre, sous-titre, réglages, légende ; « Chiffres » montre le tableau à la place du graphique. */
export function ChartCard({
  title,
  sub,
  actions,
  legend,
  table,
  children,
  className = "",
  id,
}: {
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
  legend?: ReactNode;
  table?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section id={id} aria-label={title} className={`${card} viz flex min-w-0 flex-col gap-3 p-4 ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className={sectionTitle}>{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {table && <Toggle label="Affichage" value={asTable ? "t" : "g"} options={[{ key: "g", label: "Graphique" }, { key: "t", label: "Chiffres" }]} onChange={(v) => setAsTable(v === "t")} />}
        </div>
      </header>
      {legend && !asTable && legend}
      {asTable && table ? <div className="max-h-[420px] overflow-auto">{table}</div> : children}
    </section>
  );
}

/** Tableau simple (vue en chiffres d'un graphique). */
export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-white text-slate-500">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={`py-1.5 pr-3 font-semibold ${i ? "text-right" : ""}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-slate-100">
            {r.map((c, j) => (
              <td key={j} className={`py-1.5 pr-3 ${j ? "text-right tabular-nums text-slate-900" : "text-slate-700"}`}>
                {typeof c === "number" ? fmt(c) : c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Graduations « rondes » (1, 2, 5 × 10ⁿ) de 0 à au moins `max`, quatre au plus. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

// ---------- Barres empilées horizontales ----------

export type StackRow = { key: string; label: string; hint?: string; values: number[]; aside?: ReactNode; asideTip?: string };

/**
 * Une ligne par catégorie (secteur, Tier, commercial…), segments empilés par série. « Nombre » : longueur proportionnelle au total ;
 * « Part » : chaque ligne sur toute la largeur. Un clic sur le libellé filtre la page sur cette catégorie.
 */
export function StackBars({
  rows,
  series,
  share = false,
  onPick,
  picked,
  unit = "fiches",
}: {
  rows: StackRow[];
  series: Series[];
  share?: boolean;
  onPick?: (key: string) => void;
  picked?: string;
  unit?: string;
}) {
  const { tip, show, hide } = useTip();
  const totals = rows.map((r) => r.values.reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  if (!rows.length) return <Empty />;
  return (
    <div className="grid grid-cols-[minmax(0,max-content)_minmax(4rem,1fr)_auto] items-center gap-x-3 gap-y-1.5" onPointerLeave={hide}>
      {rows.map((r, i) => {
        const total = totals[i];
        const content = (hovered?: number) => ({
          title: `${r.label} · ${fmt(total)} ${unit}`,
          rows: series
            .map((s, j) => ({ label: s.label, value: `${fmt(r.values[j])} · ${pct(total ? r.values[j] / total : 0)}`, color: s.color, strong: hovered === undefined || hovered === j }))
            .filter((x, j) => r.values[j] > 0),
          foot: r.asideTip,
        });
        const labelCls = `max-w-[8rem] truncate sm:max-w-[12rem] text-left text-sm ${picked === r.key ? "font-semibold text-slate-900 underline underline-offset-2" : "text-slate-700"}`;
        return (
          <div key={r.key} className="contents">
            {onPick ? (
              <button type="button" onClick={() => onPick(r.key)} title={r.hint ?? `Voir seulement : ${r.label}`} className={`${labelCls} hover:text-slate-900 hover:underline`}>
                {r.label}
              </button>
            ) : (
              <span title={r.hint} className={labelCls}>
                {r.label}
              </span>
            )}
            <div
              tabIndex={0}
              aria-label={`${r.label} : ${series.map((s, j) => `${s.label} ${fmt(r.values[j])}`).join(", ")}`}
              className="flex h-3.5 gap-[2px] rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
              style={{ width: share ? "100%" : `${Math.max(total ? 1.5 : 0, (total / max) * 100)}%` }}
              onFocus={(e) => show(e, content())}
              onBlur={hide}
            >
              {r.values.map((v, j) =>
                v > 0 ? (
                  <div
                    key={series[j].key}
                    className="h-full min-w-[2px] first:rounded-l-[4px] last:rounded-r-[4px] transition-opacity hover:opacity-80"
                    style={{ flexGrow: v, flexBasis: 0, background: series[j].color }}
                    onPointerMove={(e) => show(e, content(j))}
                  />
                ) : null
              )}
            </div>
            <span className="whitespace-nowrap text-right text-xs tabular-nums text-slate-500">{r.aside ?? fmt(total)}</span>
          </div>
        );
      })}
      <Tip tip={tip} />
    </div>
  );
}

// ---------- Colonnes dans le temps ----------

export type ColumnPoint = { key: string; label: string; long: string; values: number[]; extra?: TipRow[] };

/**
 * Colonnes par jour (ou semaine), axe gradué, une infobulle par colonne avec toutes les séries. Empilées par défaut ; `grouped` : côte à côte,
 * pour des mesures qui ne s'additionnent pas (réponses et démos).
 */
export function Columns({ points, series, height = 180, unit = "", grouped = false, format = fmt }: { points: ColumnPoint[]; series: Series[]; height?: number; unit?: string; grouped?: boolean; format?: (v: number) => string }) {
  const { tip, show, hide } = useTip();
  const totals = points.map((p) => p.values.reduce((a, b) => a + b, 0));
  const grid = ticks(Math.max(...(grouped ? points.flatMap((p) => p.values) : totals), 0));
  const top = grid[grid.length - 1];
  const every = Math.ceil(points.length / 8);
  const gap = points.length > 45 ? "gap-px" : "gap-[2px]";
  const content = (i: number) => ({
    title: points[i].long,
    rows: [
      ...(series.length > 1 && !grouped ? [{ label: unit ? `${unit} au total` : "au total", value: format(totals[i]) }] : []),
      ...series.map((s, j) => ({ label: s.label, value: format(points[i].values[j]), color: s.color })),
      ...(points[i].extra ?? []),
    ],
  });
  return (
    <div className="flex flex-col gap-1 pt-2" onPointerLeave={hide}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <div className="relative text-right text-[11px] tabular-nums text-slate-400" style={{ height }} aria-hidden>
          <span className="invisible whitespace-nowrap">{format(top)}</span>
          {grid.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ bottom: `${(t / top) * 100}%` }}>
              {format(t)}
            </span>
          ))}
        </div>
        <div className="relative" style={{ height }}>
          {grid.map((t) => (
            <div key={t} aria-hidden className="absolute inset-x-0 h-px" style={{ bottom: `${(t / top) * 100}%`, background: "var(--viz-grid)" }} />
          ))}
          <div className={`absolute inset-0 flex items-end ${gap}`}>
            {points.map((p, i) => (
              <div
                key={p.key}
                tabIndex={0}
                aria-label={`${p.long} : ${series.map((s, j) => `${s.label} ${format(p.values[j])}`).join(", ")}`}
                className={`flex h-full min-w-0 flex-1 gap-[2px] rounded-t-[4px] outline-none hover:bg-slate-100/60 focus-visible:bg-slate-100/60 ${grouped ? "items-end" : "flex-col-reverse"}`}
                onPointerMove={(e) => show(e, content(i))}
                onFocus={(e) => show(e, content(i))}
                onBlur={hide}
              >
                {p.values.map((v, j) =>
                  v > 0 || grouped ? (
                    <div
                      key={series[j].key}
                      className={grouped ? "min-w-0 flex-1 rounded-t-[4px]" : "w-full shrink-0 last:rounded-t-[4px]"}
                      style={{ height: grouped ? `${(v / top) * 100}%` : `calc(${(v / top) * 100}% - 2px)`, minHeight: v > 0 ? 2 : 0, background: series[j].color }}
                    />
                  ) : null
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2" aria-hidden>
        <span className="invisible whitespace-nowrap text-[11px] tabular-nums">{format(top)}</span>
        <div className={`flex ${gap}`}>
          {points.map((p, i) => (
            <span key={p.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-[11px] text-slate-400">
              {i % every === 0 ? p.label : ""}
            </span>
          ))}
        </div>
      </div>
      <Tip tip={tip} />
    </div>
  );
}

// ---------- Courbe ----------

/** Courbe d'une part (0 à 1) dans le temps : axe resserré autour des valeurs, ligne verticale qui suit le pointeur jusqu'au point le plus proche. */
export function Line({ points, color, height = 160, label }: { points: { key: string; label: string; long: string; value: number }[]; color: string; height?: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <Empty />;
  const values = points.map((p) => p.value);
  const lo = Math.max(0, Math.floor((Math.min(...values) - 0.01) * 50) / 50);
  const hi = Math.min(1, Math.ceil((Math.max(...values) + 0.01) * 50) / 50);
  const y = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  const grid = [lo, (lo + hi) / 2, hi];
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.round(((e.clientX - r.left) / r.width) * (points.length - 1)));
  };
  const at = hover ?? points.length - 1;
  const every = Math.ceil(points.length / 6);
  return (
    <div className="flex flex-col gap-1 pt-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <div className="relative w-9 text-right text-[11px] tabular-nums text-slate-400" style={{ height }} aria-hidden>
          {grid.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {pct(t)}
            </span>
          ))}
        </div>
        <div
          className="relative outline-none"
          style={{ height }}
          tabIndex={0}
          role="img"
          aria-label={`${label} : de ${pct(values[0], 1)} à ${pct(values[values.length - 1], 1)}`}
          onPointerMove={pick}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setHover(Math.max(0, at - 1));
            if (e.key === "ArrowRight") setHover(Math.min(points.length - 1, at + 1));
          }}
        >
          {grid.map((t) => (
            <div key={t} aria-hidden className="absolute inset-x-0 h-px" style={{ top: `${y(t)}%`, background: "var(--viz-grid)" }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <path d={`${path} L100,100 L0,100 Z`} fill={color} opacity={0.12} />
            <path d={path} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          <div aria-hidden className="absolute inset-y-0 w-px bg-slate-400/60" style={{ left: `${x(at)}%` }} />
          <div aria-hidden className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white" style={{ left: `${x(at)}%`, top: `${y(points[at].value)}%`, background: color }} />
          <div
            className={`pointer-events-none absolute -top-1 whitespace-nowrap rounded-md bg-white px-2 py-1 text-xs shadow ring-1 ring-slate-200 ${x(at) > 60 ? "-translate-x-full" : ""}`}
            style={{ left: `calc(${x(at)}% + ${x(at) > 60 ? -8 : 8}px)` }}
          >
            <span className="font-semibold tabular-nums text-slate-900">{pct(points[at].value, 1)}</span> <span className="text-slate-500">{points[at].long}</span>
          </div>
        </div>
      </div>
      <div className="ml-11 flex justify-between text-[11px] text-slate-400" aria-hidden>
        {points.filter((_, i) => i % every === 0 || i === points.length - 1).map((p) => (
          <span key={p.key}>{p.label}</span>
        ))}
      </div>
    </div>
  );
}

// ---------- Entonnoir ----------

export function Funnel({ steps, color }: { steps: { key: string; label: string; n: number; hint?: string }[]; color: string }) {
  const { tip, show, hide } = useTip();
  const max = Math.max(1, steps[0]?.n ?? 0, ...steps.map((s) => s.n));
  return (
    <ol className="flex flex-col gap-2" onPointerLeave={hide}>
      {steps.map((s, i) => {
        const before = i ? steps[i - 1].n : null;
        const rate = before ? s.n / before : null;
        const content = { title: s.label, rows: [{ label: "fiches", value: fmt(s.n) }, ...(rate !== null ? [{ label: `de l'étape « ${steps[i - 1].label} »`, value: pct(rate, 1) }] : [])], foot: s.hint };
        return (
          <li key={s.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3">
            <span className="truncate text-sm text-slate-700" title={s.hint}>
              {s.label}
            </span>
            <div className="h-6 rounded-[4px] bg-slate-100/70">
              <div
                tabIndex={0}
                aria-label={`${s.label} : ${fmt(s.n)}`}
                className="h-full rounded-[4px] outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-blue-600/40"
                style={{ width: `${Math.max(s.n ? 1.5 : 0, (s.n / max) * 100)}%`, background: color }}
                onPointerMove={(e) => show(e, content)}
                onFocus={(e) => show(e, content)}
                onBlur={hide}
              />
            </div>
            <span className="w-24 text-right text-xs tabular-nums">
              <span className="font-semibold text-slate-900">{fmt(s.n)}</span>
              {rate !== null && <span className="text-slate-500"> · {pct(rate)}</span>}
            </span>
          </li>
        );
      })}
      <Tip tip={tip} />
    </ol>
  );
}

// ---------- Carte de chaleur ----------

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const DAY_NAMES = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

/** Jour × heure : volume d'appels ou part de personnes jointes (une case avec moins de 3 appels n'a pas de taux). */
export function Heatmap({ cells, metric }: { cells: { calls: number; reached: number }[][]; metric: "rate" | "calls" }) {
  const { tip, show, hide } = useTip();
  const used = cells.flatMap((row, d) => row.map((c, h) => ({ d, h, c }))).filter((x) => x.c.calls > 0);
  if (!used.length) return <Empty text="Aucun appel sur la période." />;
  const hours = Array.from({ length: Math.max(19, ...used.map((x) => x.h)) - Math.min(8, ...used.map((x) => x.h)) + 1 }, (_, i) => Math.min(8, ...used.map((x) => x.h)) + i);
  const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => d < 5 || cells[d].some((c) => c.calls > 0));
  const value = (c: { calls: number; reached: number }) => (metric === "calls" ? c.calls : c.calls >= 3 ? c.reached / c.calls : null);
  const max = Math.max(...used.map((x) => value(x.c) ?? 0), metric === "rate" ? 0.01 : 1);
  return (
    <div className="flex flex-col gap-2" onPointerLeave={hide}>
      <div className="overflow-x-auto">
        <div className="grid min-w-[520px] gap-[2px]" style={{ gridTemplateColumns: `2.5rem repeat(${hours.length}, minmax(0, 1fr))` }}>
          <span />
          {hours.map((h) => (
            <span key={h} className="text-center text-[11px] tabular-nums text-slate-400">
              {h} h
            </span>
          ))}
          {days.map((d) => (
            <div key={d} className="contents">
              <span className="self-center text-xs text-slate-500">{DAYS[d]}</span>
              {hours.map((h) => {
                const c = cells[d][h];
                const v = value(c);
                const content = {
                  title: `${DAY_NAMES[d]}, ${h} h – ${h + 1} h`,
                  rows: [
                    { label: "appels", value: fmt(c.calls) },
                    { label: "personnes jointes", value: fmt(c.reached) },
                    ...(c.calls ? [{ label: "de joints", value: c.calls >= 3 ? pct(c.reached / c.calls) : "—" }] : []),
                  ],
                  foot: c.calls && c.calls < 3 ? "Moins de 3 appels : pas de taux." : undefined,
                };
                return (
                  <div
                    key={h}
                    tabIndex={c.calls ? 0 : -1}
                    aria-label={`${DAY_NAMES[d]} ${h} h : ${fmt(c.calls)} appels, ${fmt(c.reached)} joints`}
                    className="h-7 rounded-[4px] outline-none ring-inset transition-shadow hover:ring-2 hover:ring-slate-900/30 focus-visible:ring-2 focus-visible:ring-blue-600/50"
                    style={{
                      background: v === null ? (c.calls ? "var(--viz-seq-low)" : "transparent") : `color-mix(in oklab, var(--viz-seq) ${Math.round(12 + (v / max) * 88)}%, var(--viz-seq-low))`,
                      boxShadow: c.calls ? undefined : "inset 0 0 0 1px var(--viz-grid)",
                    }}
                    onPointerMove={(e) => show(e, content)}
                    onFocus={(e) => show(e, content)}
                    onBlur={hide}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-500" aria-hidden>
        <span>{metric === "calls" ? "Peu d'appels" : "Peu de joints"}</span>
        <span className="h-2 w-28 rounded-full" style={{ background: "linear-gradient(90deg, color-mix(in oklab, var(--viz-seq) 12%, var(--viz-seq-low)), var(--viz-seq))" }} />
        <span>{metric === "calls" ? `${fmt(max)} appels` : `${pct(max)} de joints`}</span>
      </div>
      <Tip tip={tip} />
    </div>
  );
}

// ---------- Liste de barres ----------

/** Une barre par élément (une seule série, une seule couleur), triée ; la part du total à droite. */
export function BarList({ items, color, unit = "" }: { items: { key: string; label: string; n: number }[]; color: string; unit?: string }) {
  const { tip, show, hide } = useTip();
  const total = items.reduce((a, b) => a + b.n, 0);
  const max = Math.max(1, ...items.map((i) => i.n));
  if (!items.length) return <Empty />;
  return (
    <ul className="flex flex-col gap-1.5" onPointerLeave={hide}>
      {items.map((it) => {
        const content = { title: it.label, rows: [{ label: unit, value: fmt(it.n) }, { label: "du total", value: pct(total ? it.n / total : 0, 1) }] };
        return (
          <li key={it.key} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-3">
            <span className="truncate text-sm text-slate-700">{it.label}</span>
            <div
              tabIndex={0}
              aria-label={`${it.label} : ${fmt(it.n)}`}
              className="h-3 rounded-[4px] outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-blue-600/40"
              style={{ width: `${Math.max(1.5, (it.n / max) * 100)}%`, background: color }}
              onPointerMove={(e) => show(e, content)}
              onFocus={(e) => show(e, content)}
              onBlur={hide}
            />
            <span className="w-20 text-right text-xs tabular-nums">
              <span className="font-semibold text-slate-900">{fmt(it.n)}</span> <span className="text-slate-500">{pct(total ? it.n / total : 0)}</span>
            </span>
          </li>
        );
      })}
      <Tip tip={tip} />
    </ul>
  );
}

export function Empty({ text = "Rien sur cette période." }: { text?: string }) {
  return <p className="py-6 text-center text-sm text-slate-400">{text}</p>;
}
