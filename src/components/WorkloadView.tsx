"use client";

import { useState } from "react";
import { CHANNELS } from "@/lib/marketShared";
import { card } from "@/lib/ui";
import { ChartCard, Columns, DataTable, Legend, Toggle, fmt, type Series } from "@/components/MarketCharts";
import type { Workload, WorkloadSeries } from "@/lib/workload";

/** Pilotage › Charge : départs de fiches, étapes à faire par jour (par canal) et temps estimé, pour l'équipe ou une personne. */

const CHANNEL_SERIES: Series[] = CHANNELS.map((c, i) => ({ key: c.key, label: c.label, color: `var(--viz-ch-${i + 1})` }));
const CAPACITY_H = 7;

export function WorkloadView({ data, me }: { data: Workload; me: string }) {
  const options = [...(data.people.length > 1 ? [{ key: "team", label: "Équipe" }] : []), ...data.people.map((p) => ({ key: p.id, label: p.name }))];
  const [who, setWho] = useState(data.byPerson[me] ? me : (options[0]?.key ?? "team"));
  const s: WorkloadSeries = who === "team" ? data.team : (data.byPerson[who] ?? data.team);
  const points = (rows: number[][]) => data.days.map((d, i) => ({ key: d.key, label: d.label, long: d.long, values: rows.map((r) => r[i]) }));
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const busiest = s.hours.reduce((best, h, i) => (h > s.hours[best] ? i : best), 0);
  const over = s.hours.filter((h) => h > CAPACITY_H).length;
  // La colonne d'aujourd'hui (la première, un jour ouvré) compte aussi ce qui est déjà fait ; les totaux « à envoyer / à passer » ne comptent que le reste.
  const cell = (c: keyof WorkloadSeries["done"], i: number) => (i === 0 && s.done[c] ? `${s[c][i]} (dont ${s.done[c]} faits)` : s[c][i]);
  const doneLine = CHANNELS.filter((c) => s.done[c.key])
    .map((c) => `${c.label} ${s.done[c.key]} sur ${s[c.key][0]}`)
    .join(", ");
  const kpis = [
    ["Fiches qui partent", fmt(sum(s.starts))],
    ["Mails à envoyer", fmt(sum(s.EMAIL) - s.done.EMAIL)],
    ["Appels à passer", fmt(sum(s.CALL) - s.done.CALL)],
    ["Jour le plus chargé", s.hours[busiest] ? `${s.hours[busiest].toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h · ${data.days[busiest].label}` : "—"],
  ];
  const head = (label: string) => ["Jour", label];
  return (
    <div className="flex flex-col gap-5" data-testid="workload">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {options.length > 1 && <Toggle label="Personne" value={who} options={options} onChange={setWho} />}
        <p className="text-xs text-slate-500">
          {data.days.length} prochains jours ouvrés · {over ? `${over} jour(s) au-dessus de ${CAPACITY_H} h` : `jamais plus de ${CAPACITY_H} h par jour`}
        </p>
      </div>
      <section className={`${card} grid grid-cols-2 gap-4 p-4 md:grid-cols-4`}>
        {kpis.map(([label, value]) => (
          <div key={label}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
            <p className="text-xl font-semibold tabular-nums text-slate-900">{value}</p>
          </div>
        ))}
      </section>
      <ChartCard
        title="Départs de fiches"
        sub="Fiches dont la séquence démarre ce jour-là (J0)."
        table={<DataTable head={head("Fiches")} rows={data.days.map((d, i) => [d.long, s.starts[i]])} />}
      >
        <Columns points={points([s.starts])} series={[{ key: "starts", label: "Fiches qui partent", color: "var(--viz-seq)" }]} height={140} />
      </ChartCard>
      <ChartCard
        title="Étapes par jour"
        sub={`Aujourd'hui : toute la journée, déjà fait compris${doneLine ? ` (déjà faits : ${doneLine})` : ""}. Ensuite : tâches prévues, puis la suite de chaque séquence d'après la cadence, si personne ne répond (chaque réponse ou personne jointe arrête la fiche plus tôt).`}
        legend={<Legend series={CHANNEL_SERIES} />}
        table={<DataTable head={["Jour", ...CHANNELS.map((c) => c.label)]} rows={data.days.map((d, i) => [d.long, ...CHANNELS.map((c) => cell(c.key, i))])} />}
      >
        <Columns points={points(CHANNELS.map((c) => s[c.key]))} series={CHANNEL_SERIES} unit="étapes" height={200} />
      </ChartCard>
      <ChartCard
        title="Temps estimé par jour"
        sub={`Appel 5 min, mail, LinkedIn ou WhatsApp 1 min (durées de l'agenda). Repère : ${CAPACITY_H} h de prospection par jour.`}
        table={<DataTable head={head("Heures")} rows={data.days.map((d, i) => [d.long, s.hours[i].toLocaleString("fr-FR", { maximumFractionDigits: 1 })])} />}
      >
        <Columns points={points([s.hours])} series={[{ key: "hours", label: "heures", color: "var(--viz-ch-1)" }]} height={160} format={(v) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h`} />
      </ChartCard>
    </div>
  );
}
