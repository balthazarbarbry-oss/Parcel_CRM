import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { CleanupButton } from "@/components/CleanupButton";
import { cleanupPreview, MIN_MONTHLY_VISITS, MIN_REVENUE_YEAR, NO_TRAFFIC_RANK, type CleanupRow, type CleanupRule } from "@/lib/prestaCleanup";
import { card, pageTitle } from "@/lib/ui";

export const metadata = { title: "Nettoyage" };

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fr = (n: number) => n.toLocaleString("fr-FR");
const host = (w: string | null) => (w ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");

/** Pourquoi la fiche est dans la règle, en clair. */
function detail(rule: CleanupRule, r: CleanupRow) {
  if (rule === "inactif") return `CA 0 € en ${r.revenueYear}`;
  if (rule === "secteurs") return r.sector ?? "";
  const parts = [];
  if (r.trafficRank != null && r.trafficRank >= NO_TRAFFIC_RANK) parts.push("popularité : tout en bas du classement");
  if (r.monthlyVisits != null && r.monthlyVisits < MIN_MONTHLY_VISITS) parts.push(`~${fr(r.monthlyVisits)} visites/mois`);
  return parts.join(" · ");
}

function Line({ rule, row, why }: { rule: CleanupRule; row: CleanupRow; why?: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm">
      <Link href={`/companies/${row.id}`} className="font-semibold text-slate-900 hover:underline">{row.name}</Link>
      <span className="text-slate-500">{host(row.website)}</span>
      <span className="text-slate-500">{why ?? detail(rule, row)}</span>
    </li>
  );
}

async function Section({ rule, title, intro, notes }: { rule: CleanupRule; title: string; intro: string; notes: string[] }) {
  const { del, kept } = await cleanupPreview(rule);
  const bySector = new Map<string, [number, number]>();
  if (rule === "secteurs") {
    for (const r of del) bySector.set(r.sector ?? "—", [(bySector.get(r.sector ?? "—")?.[0] ?? 0) + 1, bySector.get(r.sector ?? "—")?.[1] ?? 0]);
    for (const { row } of kept) bySector.set(row.sector ?? "—", [bySector.get(row.sector ?? "—")?.[0] ?? 0, (bySector.get(row.sector ?? "—")?.[1] ?? 0) + 1]);
  }
  return (
    <section className={`${card} flex flex-col gap-4 p-5`} data-rule={rule}>
      <div>
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <p className="text-sm text-slate-600">{intro}</p>
      </div>
      <p className="text-sm text-slate-700">
        <strong className="text-base text-red-800" data-stat={`cleanup-${rule}`}>{fr(del.length)}</strong> fiche(s) à supprimer
        {kept.length > 0 && <> · <strong data-stat={`cleanup-${rule}-kept`}>{fr(kept.length)}</strong> gardée(s) par exception</>}
      </p>
      {bySector.size > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {[...bySector].map(([sector, [d, k]]) => (
            <li key={sector} className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">{sector} : {fr(d)} à supprimer{k ? `, ${fr(k)} gardée(s)` : ""}</li>
          ))}
        </ul>
      )}
      {del.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Voir un échantillon des fiches à supprimer</summary>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {del.slice(0, 15).map((r) => <Line key={r.id} rule={rule} row={r} />)}
          </ul>
        </details>
      )}
      {kept.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Voir un échantillon des fiches gardées</summary>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {kept.slice(0, 15).map(({ row, why }) => <Line key={row.id} rule={rule} row={row} why={`gardée : ${why}`} />)}
          </ul>
        </details>
      )}
      {notes.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-slate-500">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      <CleanupButton rule={rule} count={del.length} />
    </section>
  );
}

/** Nettoyage des boutiques PrestaShop : ce que chaque règle supprimerait, vérifiable avant de confirmer (réservé aux administrateurs). */
export default async function CleanupPage() {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") redirect("/companies");
  const presta = { cms: "PRESTASHOP" as const, status: { notIn: FOLLOW_STATUSES } };
  const [total, zeroOld, revenueUnknown, noTraffic] = await Promise.all([
    prisma.company.count({ where: presta }),
    prisma.company.count({ where: { ...presta, revenue: 0, OR: [{ revenueYear: null }, { revenueYear: { lt: MIN_REVENUE_YEAR } }] } }),
    prisma.company.count({ where: { ...presta, revenue: null } }),
    prisma.company.count({ where: { ...presta, trafficRank: null, monthlyVisits: null } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/companies" className="text-sm font-medium text-slate-500 hover:text-slate-900">← Entreprises</Link>
        <h1 className={`${pageTitle} mt-2`}>Nettoyage des boutiques PrestaShop</h1>
        <p className="text-sm text-slate-500">
          {fr(total)} boutique(s) PrestaShop concernée(s). Les clients en suivi (démo planifiée et après) ne sont jamais touchés. Rien n&apos;est supprimé avant ton clic ; les fiches supprimées restent 30 jours dans la corbeille.
        </p>
      </div>
      <Section
        rule="inactif"
        title="Inactives : chiffre d'affaires nul"
        intro={`Le chiffre d'affaires de la dernière année publiée (${MIN_REVENUE_YEAR} ou après) est exactement 0 €.`}
        notes={[`${fr(zeroOld)} fiche(s) à 0 € mais d'une année plus ancienne (ou sans année) : gardées.`, `${fr(revenueUnknown)} fiche(s) sans chiffre d'affaires connu : gardées (inconnu ne veut pas dire nul).`]}
      />
      <Section
        rule="secteurs"
        title="Secteurs : Cadeaux, Mode, Alimentation"
        intro="Cadeaux, Mode & accessoires et Alimentation & boissons. Exceptions gardées : mode de sport ou vêtements techniques ; compléments alimentaires, aliments pour animaux ou aliments techniques (repérés par le nom, le site et les tags)."
        notes={["Une fiche sans secteur renseigné n'est jamais touchée."]}
      />
      <Section
        rule="trafic"
        title="Sites sans visiteurs"
        intro={`Pratiquement aucun trafic : tout en bas du classement de popularité du fichier de boutiques importé, ou moins de ${MIN_MONTHLY_VISITS} visites par mois quand c'est connu.`}
        notes={[`${fr(noTraffic)} fiche(s) sans aucune donnée de trafic : gardées.`]}
      />
    </div>
  );
}
