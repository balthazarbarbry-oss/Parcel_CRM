import Link from "next/link";
import { dashboardData } from "@/lib/dashboard";
import { TRI_EMAILS, TRI_MOBILES } from "@/lib/triQueueShared";
import { RELEVANCE_UNSET, companyCmsLabels, companyRelevanceColors, companyRelevanceLabels, filterStatusChip, filterStatusLabel, type FilterStatus } from "@/lib/labels";
import { card, fieldLabel, pageTitle, pill, sectionTitle, toolPageInner, toolPageOuter } from "@/lib/ui";

export const dynamic = "force-dynamic";

const n = (v: number) => v.toLocaleString("fr-FR");
const pct = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
const cmsName = (c: string) => (c === "none" ? "Non renseignée" : (companyCmsLabels[c as keyof typeof companyCmsLabels] ?? c));
const link = "font-semibold text-slate-900 underline-offset-2 hover:underline";

/** Un chiffre cliquable : `stat` sert de repère aux tests. */
function Num({ stat, v, href }: { stat: string; v: number; href?: string }) {
  const cls = `tabular-nums ${href ? link : "font-semibold text-slate-900"}`;
  return href ? (
    <Link href={href} data-stat={stat} className={cls}>
      {n(v)}
    </Link>
  ) : (
    <span data-stat={stat} className={cls}>
      {n(v)}
    </span>
  );
}

function Todo({ stat, label, v, href, hint, tone }: { stat: string; label: string; v: number; href: string; hint?: string; tone: string }) {
  return (
    <Link href={href} className={`${card} flex flex-col gap-1 p-4 transition-colors hover:border-slate-300 hover:bg-slate-50`}>
      <span className={fieldLabel}>{label}</span>
      <span data-stat={stat} className={`text-3xl font-semibold tabular-nums ${tone}`}>
        {n(v)}
      </span>
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </Link>
  );
}

/** Tableau de bord des fiches : à trier, à contacter, statuts, pertinence, plateformes et activité récente. Chaque chiffre mène à la liste qu'il compte. */
export default async function DashboardPage() {
  const { total, tri, overview, statuses, relevance, relevanceOrder, days, agreement } = await dashboardData();
  const toSort = tri.shopify + tri.presta + tri.autres;
  const maxSorted = Math.max(1, ...days.map((d) => d.sorted));

  return (
    <div className={toolPageOuter}>
      <div className={`${toolPageInner} flex flex-col gap-6 pb-10`}>
        <div className="flex flex-col gap-1">
          <h1 className={pageTitle}>Tableau de bord</h1>
          <p className="text-sm text-slate-500">
            <span data-stat="total">{n(total)}</span> fiches au total. Chaque chiffre est cliquable et mène à la liste qu&apos;il compte.
          </p>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className={sectionTitle}>À traiter</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Todo stat="tri-shopify" label="Shopify à trier" v={tri.shopify} href="/tri?mode=shopify" hint="Sans critère de pertinence" tone="text-amber-800" />
            <Todo stat="tri-presta" label="PrestaShop à trier" v={tri.presta} href="/tri?mode=presta" hint="Sans critère de pertinence" tone="text-amber-800" />
            {tri.autres > 0 && <Todo stat="tri-autres" label="Autres à trier" v={tri.autres} href="/tri?mode=autres" hint="Autre plateforme ou inconnue, sans pertinence" tone="text-amber-800" />}
            <Todo
              stat="tri-contacts"
              label="À contacter"
              v={tri.contacts}
              href="/tri?mode=contacts"
              hint={`Pas encore prospectées : il leur manque ${TRI_EMAILS} emails et/ou ${TRI_MOBILES} mobile`}
              tone="text-red-700"
            />
            <div className={`${card} flex flex-col gap-1 p-4`}>
              <span className={fieldLabel}>Ce qui manque (à contacter)</span>
              <ul className="flex flex-col gap-1 text-sm text-slate-700">
                <li>
                  Mobile 06/07 : <Num stat="gap-phone" v={overview.phone} href="/tri?mode=contacts&gap=phone" />
                </li>
                <li>
                  Moins de {TRI_EMAILS} emails : <Num stat="gap-email" v={overview.email} href="/tri?mode=contacts&gap=email" />
                </li>
                <li className="text-xs text-slate-500">
                  Les deux à la fois : <span data-stat="gap-both">{n(overview.both)}</span>
                </li>
              </ul>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Fiches sans pertinence : <span data-stat="to-sort">{n(toSort)}</span> en tout (Shopify + PrestaShop + autres).
          </p>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={`${card} flex flex-col gap-3 p-5`}>
            <h2 className={sectionTitle}>Statuts</h2>
            <ul className="flex flex-col gap-2">
              {statuses.map(([s, v]) => (
                <li key={s} className="flex items-center gap-3">
                  <Link href={`/companies?status=${s}`} className={`${pill} w-44 shrink-0 justify-start ${filterStatusChip(s as FilterStatus)}`}>
                    {filterStatusLabel(s as FilterStatus)}
                  </Link>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-blue-900/70" style={{ width: `${pct(v, total)}%` }} />
                  </span>
                  <span className="w-24 shrink-0 text-right text-sm text-slate-600">
                    <Num stat={`status-${s}`} v={v} href={`/companies?status=${s}`} /> <span className="text-xs text-slate-400">{pct(v, total)} %</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">Une entreprise peut être à contacter (un email) et à appeler (un numéro) : ces deux lignes se recoupent. « Archivée » = pertinence « Peu ».</p>
          </section>

          <section className={`${card} flex flex-col gap-3 p-5`}>
            <h2 className={sectionTitle}>Pertinence</h2>
            <ul className="flex flex-col gap-2">
              {relevanceOrder.map((r) => {
                const v = relevance[r] ?? 0;
                const color = r === "none" ? RELEVANCE_UNSET : companyRelevanceColors[r as keyof typeof companyRelevanceColors];
                const label = r === "none" ? RELEVANCE_UNSET.label : companyRelevanceLabels[r as keyof typeof companyRelevanceLabels];
                return (
                  <li key={r} className="flex items-center gap-3">
                    <Link href={`/companies?relevance=${r}`} className={`${pill} w-44 shrink-0 justify-start ${color.bg} ${color.text}`}>
                      {label}
                    </Link>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className={`block h-full rounded-full ${color.bg}`} style={{ width: `${pct(v, total)}%` }} />
                    </span>
                    <span className="w-24 shrink-0 text-right text-sm text-slate-600">
                      <Num stat={`relevance-${r}`} v={v} href={`/companies?relevance=${r}`} /> <span className="text-xs text-slate-400">{pct(v, total)} %</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-slate-500">Les fiches « Non classifié » se trient dans l&apos;onglet de leur plateforme ; « Peu » sort de la pipeline.</p>
          </section>
        </div>

        <section className={`${card} flex flex-col gap-3 p-5`}>
          <h2 className={sectionTitle}>Plateformes</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left">
                  {["Plateforme", "Fiches", "À trier", "À contacter", "En suivi", "Perdu", "Archivée"].map((h, i) => (
                    <th key={h} className={`${fieldLabel} py-2 ${i === 0 ? "" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.platforms.map((p) => (
                  <tr key={p.cms}>
                    <td className="py-2 font-medium text-slate-800">{cmsName(p.cms)}</td>
                    <td className="py-2 text-right">
                      <Num stat={`cms-${p.cms}-total`} v={p.total} href={`/companies?cms=${p.cms}`} />
                    </td>
                    <td className="py-2 text-right">
                      <Num stat={`cms-${p.cms}-sort`} v={p.toSort} href={`/companies?cms=${p.cms}&relevance=none`} />
                    </td>
                    <td className="py-2 text-right">
                      <Num stat={`cms-${p.cms}-contact`} v={p.toContact} href={`/tri?mode=contacts&cms=${p.cms}`} />
                    </td>
                    <td className="py-2 text-right text-slate-600">
                      <span data-stat={`cms-${p.cms}-following`}>{n(p.following)}</span>
                    </td>
                    <td className="py-2 text-right">
                      <Num stat={`cms-${p.cms}-lost`} v={p.lost} href={`/companies?cms=${p.cms}&status=LOST`} />
                    </td>
                    <td className="py-2 text-right">
                      <Num stat={`cms-${p.cms}-archived`} v={p.archived} href={`/companies?cms=${p.cms}&status=ARCHIVED`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">« À trier » compte toutes les fiches sans pertinence de la plateforme ; « En suivi » : de « Call de démo planifié » au déploiement.</p>
        </section>

        <section className={`${card} flex flex-col gap-3 p-5`}>
          <h2 className={sectionTitle}>Score de pertinence Parcel : accord avec tes classements</h2>
          {agreement.unratedTotal > 0 && (
            <p className="text-sm text-slate-700">
              Si on appliquait le score aux <span data-stat="split-total" className="font-semibold">{n(agreement.unratedTotal)}</span> fiches sans pertinence :{" "}
              <span data-stat="split-EXTREMELY" className="font-semibold">{n(agreement.split.EXTREMELY)}</span> Extrêmement ·{" "}
              <span data-stat="split-VERY" className="font-semibold">{n(agreement.split.VERY)}</span> Très ·{" "}
              <span data-stat="split-MEDIUM" className="font-semibold">{n(agreement.split.MEDIUM)}</span> Moyennement ·{" "}
              <span data-stat="split-LOW" className="font-semibold">{n(agreement.split.LOW)}</span> Peu ·{" "}
              <span data-stat="split-REVIEW" className="font-semibold">{n(agreement.split.REVIEW)}</span> à vérifier (presque aucune donnée).
            </p>
          )}
          {agreement.total === 0 ? (
            <p className="text-sm text-slate-500">Aucune fiche classée pour l&apos;instant : l&apos;accord se calcule dès que tu en as trié quelques-unes.</p>
          ) : (
            <>
              <p className="text-sm text-slate-700">
                Sur <span data-stat="agree-total" className="font-semibold">{n(agreement.total)}</span> fiches classées à la main, le score propose le même niveau pour{" "}
                <span data-stat="agree-exact" className="font-semibold">{n(agreement.exact)}</span> ({pct(agreement.exact, agreement.total)} %), à un niveau près pour{" "}
                <span data-stat="agree-near" className="font-semibold">{n(agreement.within1)}</span> ({pct(agreement.within1, agreement.total)} %).{" "}
                <span className="text-slate-500">
                  {n(agreement.lowConfidence)} fiche(s) n&apos;ont presque aucune donnée (secteur, produits, prix, visites) : le score y est peu fiable.
                </span>
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className={`${fieldLabel} py-2 text-left`}>Ton classement ↓ / score →</th>
                      {agreement.levels.map((l) => (
                        <th key={l} className={`${fieldLabel} py-2 text-right`}>
                          {companyRelevanceLabels[l]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {agreement.levels.map((mine) => (
                      <tr key={mine}>
                        <td className="py-1.5 font-medium text-slate-800">{companyRelevanceLabels[mine]}</td>
                        {agreement.levels.map((l) => (
                          <td key={l} className={`py-1.5 text-right tabular-nums ${mine === l ? "font-semibold text-emerald-700" : "text-slate-600"}`}>
                            {agreement.matrix[mine][l] || "·"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-500">Si l&apos;accord est trop bas, on ajuste les points par secteur, par taille de catalogue ou de trafic, et les seuils.</p>
            </>
          )}
        </section>

        <section className={`${card} flex flex-col gap-3 p-5`}>
          <h2 className={sectionTitle}>Activité des 14 derniers jours</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className={`${fieldLabel} py-2 text-left`}>Jour</th>
                  <th className={`${fieldLabel} py-2 text-right`}>Fiches ajoutées</th>
                  <th className={`${fieldLabel} py-2 text-left pl-6`}>Fiches triées (pertinence)</th>
                  <th className={`${fieldLabel} py-2 text-right`}>Statuts changés</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {days.map((d, i) => (
                  <tr key={d.day}>
                    <td className="py-1.5 text-slate-700">{new Date(`${d.day}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</td>
                    <td data-stat={`added-${i}`} className="py-1.5 text-right tabular-nums text-slate-600">{d.added ? n(d.added) : "·"}</td>
                    <td className="py-1.5 pl-6">
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-40 overflow-hidden rounded-full bg-slate-100">
                          <span className="block h-full rounded-full bg-amber-700" style={{ width: `${pct(d.sorted, maxSorted)}%` }} />
                        </span>
                        <span data-stat={`sorted-${i}`} className="tabular-nums text-slate-600">{d.sorted ? n(d.sorted) : "·"}</span>
                      </span>
                    </td>
                    <td data-stat={`changed-${i}`} className="py-1.5 text-right tabular-nums text-slate-600">{d.changed ? n(d.changed) : "·"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
