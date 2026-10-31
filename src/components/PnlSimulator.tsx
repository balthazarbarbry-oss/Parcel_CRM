"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { setCompanyBilling } from "@/app/actions";
import { PNL_START, pnlMonths, revenueOf } from "@/lib/pnl";
import { errorText } from "@/lib/format";

export type PnlRow = { id: string; name: string; status: string; monthlyPrice: number | null; billingStart: string | null };
export type PnlGroup = { status: string; label: string; className: string };

const MONTHS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const monthLabel = (key: string) => `${MONTHS_FR[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const UNCHECKED_KEY = "pnl:unchecked";
const field = "h-8 rounded-lg border border-black/15 bg-white px-2 text-sm";

/** Case « tout le statut » : cochée, décochée, ou entre les deux. */
function GroupBox({ checked, mixed, onChange, label }: { checked: boolean; mixed: boolean; onChange: (v: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={`Tout « ${label} »`} className="h-4 w-4" />;
}

/**
 * P&L organique simulé : le chiffre d'affaires de chaque mois à partir des clients (tarif mensuel, premier mois payé).
 * On coche un statut entier ou client par client ; les tarifs et les mois de début sont enregistrés sur la fiche, les cases restent propres à ce navigateur.
 */
export function PnlSimulator({ rows, groups }: { rows: PnlRow[]; groups: PnlGroup[] }) {
  const [data, setData] = useState(() => Object.fromEntries(rows.map((r) => [r.id, { monthlyPrice: r.monthlyPrice, billingStart: r.billingStart }])));
  const [prices, setPrices] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.monthlyPrice == null ? "" : String(r.monthlyPrice)])));
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [horizon, setHorizon] = useState(12);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [, start] = useTransition();

  // Cases décochées : retenues dans ce navigateur (une simulation, pas une donnée de l'équipe).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(UNCHECKED_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du navigateur après le rendu serveur
      if (raw) setUnchecked(new Set(JSON.parse(raw) as string[]));
    } catch {}
  }, []);
  const updateUnchecked = (next: Set<string>) => {
    setUnchecked(next);
    try {
      localStorage.setItem(UNCHECKED_KEY, JSON.stringify([...next]));
    } catch {}
  };
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(unchecked);
    for (const id of ids) {
      if (on) next.delete(id);
      else next.add(id);
    }
    updateUnchecked(next);
  };

  function save(id: string, input: { monthlyPrice?: number | null; billingStart?: string | null }) {
    setError(null);
    setData((d) => ({ ...d, [id]: { ...d[id], ...input } }));
    start(async () => {
      try {
        await setCompanyBilling(id, input);
        setSaved(id);
      } catch (e) {
        setError(errorText(e, "Enregistrement impossible"));
      }
    });
  }
  function savePrice(id: string) {
    const raw = prices[id].replace(/\s/g, "").replace(",", ".");
    const value = raw === "" ? null : Number(raw);
    if (value != null && (!Number.isFinite(value) || value < 0)) return setError("Tarif invalide : un nombre en euros par mois");
    if (value === data[id].monthlyPrice) return;
    save(id, { monthlyPrice: value });
  }

  const months = useMemo(() => pnlMonths(horizon), [horizon]);
  const startOptions = useMemo(() => pnlMonths(36), []);
  const counted = rows.filter((r) => !unchecked.has(r.id));
  const byMonth = months.map((m) => counted.reduce((sum, r) => sum + revenueOf(data[r.id], m), 0));
  const cumul = byMonth.map((_, i) => byMonth.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const paying = (m: string) => counted.filter((r) => revenueOf(data[r.id], m) > 0).length;
  const last = months[months.length - 1];
  const contributing = counted.filter((r) => months.some((m) => revenueOf(data[r.id], m) > 0));

  return (
    <div className="flex flex-col gap-5">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Chiffres clés">
        {[
          [`CA de ${monthLabel(PNL_START)}`, euros(byMonth[0] ?? 0)],
          [`CA mensuel en ${monthLabel(last)}`, euros(byMonth[byMonth.length - 1] ?? 0)],
          [`CA cumulé sur ${horizon} mois`, euros(cumul[cumul.length - 1] ?? 0)],
          [`Clients payants en ${monthLabel(last)}`, String(paying(last))],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-2xl font-semibold tabular-nums text-slate-900" data-kpi={label}>{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Chiffre d&apos;affaires par mois</h2>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Horizon
            <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className={field}>
              {[12, 18, 24, 36].map((n) => (
                <option key={n} value={n}>
                  {n} mois
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-sm tabular-nums" data-testid="pnl-table">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="sticky left-0 bg-white py-2 pr-4 font-semibold">Client</th>
                {months.map((m) => (
                  <th key={m} className="px-2 py-2 text-right font-semibold capitalize">{monthLabel(m)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {contributing.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="sticky left-0 max-w-[14rem] truncate bg-white py-1.5 pr-4 text-slate-700">{r.name}</td>
                  {months.map((m) => {
                    const v = revenueOf(data[r.id], m);
                    return <td key={m} className={`px-2 py-1.5 text-right ${v ? "text-slate-700" : "text-slate-300"}`}>{v ? euros(v) : "—"}</td>;
                  })}
                </tr>
              ))}
              {!contributing.length && (
                <tr>
                  <td colSpan={months.length + 1} className="py-4 text-center text-slate-500">Aucun client coché avec un tarif : saisis les tarifs ci-dessous.</td>
                </tr>
              )}
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td className="sticky left-0 bg-white py-2 pr-4">Chiffre d&apos;affaires</td>
                {months.map((m, i) => (
                  <td key={m} className="px-2 py-2 text-right" data-total-month={m}>{euros(byMonth[i])}</td>
                ))}
              </tr>
              <tr className="text-slate-500">
                <td className="sticky left-0 bg-white py-1 pr-4">Cumul</td>
                {months.map((m, i) => (
                  <td key={m} className="px-2 py-1 text-right" data-cumul-month={m}>{euros(cumul[i])}</td>
                ))}
              </tr>
              <tr className="text-slate-500">
                <td className="sticky left-0 bg-white py-1 pr-4">Clients payants</td>
                {months.map((m) => (
                  <td key={m} className="px-2 py-1 text-right">{paying(m)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4" aria-label="Clients et tarifs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Clients et tarifs</h2>
          {error && <p className="text-sm font-medium text-red-700" role="alert">{error}</p>}
        </div>
        <p className="text-xs text-slate-500">Coche un statut entier ou client par client. Tarif en € par mois ; « Début » : le premier mois payé.</p>
        {groups.map((g) => {
          const list = rows.filter((r) => r.status === g.status);
          if (!list.length) return null;
          const on = list.filter((r) => !unchecked.has(r.id));
          const groupMrr = on.reduce((s, r) => s + revenueOf(data[r.id], last), 0);
          return (
            <div key={g.status} className="rounded-lg border border-slate-200" data-pnl-group={g.status}>
              <label className="flex cursor-pointer items-center gap-2.5 border-b border-slate-100 bg-slate-50 px-3 py-2">
                <GroupBox checked={on.length === list.length} mixed={on.length > 0 && on.length < list.length} onChange={(v) => toggle(list.map((r) => r.id), v)} label={g.label} />
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${g.className}`}>{g.label}</span>
                <span className="text-xs text-slate-500">
                  {on.length}/{list.length} coché{on.length > 1 ? "s" : ""} · {euros(groupMrr)} en {monthLabel(last)}
                </span>
              </label>
              <ul className="divide-y divide-slate-100">
                {list.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2" data-pnl-row={r.id}>
                    <input type="checkbox" checked={!unchecked.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} aria-label={`Compter ${r.name}`} className="h-4 w-4" />
                    <Link href={`/companies/${r.id}`} className="min-w-0 flex-1 truncate font-medium text-slate-900 hover:underline max-sm:basis-[calc(100%-2rem)]">
                      {r.name}
                    </Link>
                    <label className="flex items-center gap-1.5 text-xs text-slate-500">
                      <input
                        inputMode="decimal"
                        value={prices[r.id]}
                        onChange={(e) => setPrices((p) => ({ ...p, [r.id]: e.target.value }))}
                        onBlur={() => savePrice(r.id)}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        placeholder="0"
                        aria-label={`Tarif mensuel de ${r.name}`}
                        className={`${field} w-24 text-right tabular-nums`}
                      />
                      € / mois
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-slate-500">
                      Début
                      <select
                        value={data[r.id].billingStart ?? PNL_START}
                        onChange={(e) => save(r.id, { billingStart: e.target.value })}
                        aria-label={`Premier mois payé par ${r.name}`}
                        className={`${field} capitalize`}
                      >
                        {startOptions.map((m) => (
                          <option key={m} value={m}>
                            {monthLabel(m)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {saved === r.id && <span className="text-xs text-emerald-700">✓</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {!rows.length && <p className="text-sm text-slate-500">Aucun client dans la page Clients pour l&apos;instant.</p>}
      </section>
    </div>
  );
}
