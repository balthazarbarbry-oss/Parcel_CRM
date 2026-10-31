import Link from "next/link";
import { currentUser } from "@/lib/currentUser";
import { AC_PERIODS, dashboardData, type ToContactStats } from "@/lib/dashboard";
import { LowCleanup } from "@/components/LowCleanup";
import { TRI_EMAILS, TRI_MOBILES } from "@/lib/triQueueShared";
import { RELEVANCE_UNSET, companyCmsLabels, companyRelevanceColors, companyRelevanceLabels, filterStatusChip, filterStatusLabel, pipelineStatusLabels, type FilterStatus } from "@/lib/labels";
import { card, fieldLabel, pageTitle, pill, sectionTitle, toolPageInner, toolPageOuter } from "@/lib/ui";
import { SpaceNav } from "@/components/SpaceNav";

export const metadata = { title: "Qualité des fiches" };

export const dynamic = "force-dynamic";
// La suppression groupée des « Peu » appelle une action serveur par lots : on laisse chaque lot finir tranquillement.
export const maxDuration = 60;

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

/** Lignes du travail « À contacter » (le détail de chaque chiffre au survol du libellé). */
const AC_ROWS: { k: keyof ToContactStats; label: string; hint: string; sub?: boolean }[] = [
  { k: "out", label: "Fiches passées en prospection", hint: "Sorties de « À contacter » (2 emails et 1 mobile trouvés, ou « Terminé ») : leur cycle de prospection démarre" },
  { k: "pushed", label: "dont poussées avec « Terminé »", hint: "Envoyées en prospection avec les contacts trouvés, même incomplets", sub: true },
  { k: "fiches", label: "Fiches travaillées", hint: "Au moins un contact ou une coordonnée ajoutés" },
  { k: "contacts", label: "Contacts ajoutés", hint: "À la main (Tri, fiche, extension LinkedIn), hors import et contacts lus dans les mentions légales" },
  { k: "deciders", label: "dont décideurs", hint: "Contacts ajoutés marqués décideurs", sub: true },
  { k: "emails", label: "Emails trouvés", hint: "Sur un nouveau contact ou ajoutés à un contact existant" },
  { k: "mobiles", label: "Mobiles 06/07 trouvés", hint: "Sur un nouveau contact ou ajoutés à un contact existant" },
  { k: "linkedin", label: "Profils LinkedIn trouvés", hint: "Sur un nouveau contact ou ajoutés à un contact existant" },
];

/** Pilotage › Tri, les chiffres des fiches : à trier, à contacter, statuts, pertinence, plateformes et activité récente. Chaque chiffre mène à la liste qu'il compte. */
export default async function DashboardPage() {
  const [{ total, tri, overview, statuses, relevance, relevanceOrder, days, agreement, prep, toContact }, user] = await Promise.all([dashboardData(), currentUser()]);
  const canDelete = !!user && user.role !== "RESTRICTED";
  const toSort = tri.shopify + tri.presta + tri.autres;
  const maxSorted = Math.max(1, ...days.map((d) => d.sorted));

  return (
    <div className={toolPageOuter}>
      <div className={`${toolPageInner} flex flex-col gap-6 pb-10`}>
        <SpaceNav space="pilotage" admin={canDelete} />
        <div className="flex flex-col gap-1">
          <h1 className={pageTitle}>Qualité des fiches</h1>
          <p className="text-sm text-slate-500">
            <span data-stat="total">{n(total)}</span> fiches au total. Les chiffres cliquables mènent à la liste qu&apos;ils comptent.
          </p>
        </div>

        <section className="flex flex-col gap-3" aria-label="Vue d'ensemble">
          <h2 className={sectionTitle}>Vue d&apos;ensemble</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <a href="#pipeline" className={`${card} flex flex-col gap-1 border-emerald-200 p-4 transition-colors hover:bg-emerald-50/40`}>
              <span className={fieldLabel}>Dans la pipeline</span>
              <span data-stat="prep-ready" className="text-3xl font-semibold tabular-nums text-emerald-700">{n(prep.ready)}</span>
              <span className="text-xs text-slate-500">Complètes : pertinence, plateforme et contacts</span>
            </a>
            <a href="#en-cours" className={`${card} flex flex-col gap-1 border-amber-200 p-4 transition-colors hover:bg-amber-50/40`}>
              <span className={fieldLabel}>En cours de traitement</span>
              <span data-stat="prep-progress" className="text-3xl font-semibold tabular-nums text-amber-700">{n(prep.progress)}</span>
              <span className="text-xs text-slate-500">Il manque la pertinence, la plateforme ou des contacts</span>
            </a>
            <a href="#peu" className={`${card} flex flex-col gap-1 border-red-200 p-4 transition-colors hover:bg-red-50/40`}>
              <span className={fieldLabel}>En « Peu »</span>
              <span data-stat="prep-low" className="text-3xl font-semibold tabular-nums text-red-700">{n(prep.low)}</span>
              <span className="text-xs text-slate-500">Hors pipeline : à supprimer pour alléger le CRM</span>
            </a>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <span className="bg-emerald-500" style={{ width: `${pct(prep.ready, prep.total)}%` }} />
            <span className="bg-amber-400" style={{ width: `${pct(prep.progress, prep.total)}%` }} />
            <span className="bg-red-400" style={{ width: `${pct(prep.low, prep.total)}%` }} />
          </div>
          <p className="text-xs text-slate-500">
            Chaque fiche est dans un seul de ces trois groupes : {n(prep.ready)} + {n(prep.progress)} + {n(prep.low)} = <span data-stat="prep-total">{n(prep.total)}</span> fiches.
          </p>
        </section>

        <section id="pipeline" className={`${card} flex scroll-mt-24 flex-col gap-4 p-5`}>
          <div>
            <h2 className={sectionTitle}>Dans la pipeline · {n(prep.ready)} fiches complètes</h2>
            <p className="text-sm text-slate-500">Pertinence renseignée (hors « Peu »), plateforme connue, contacts suffisants : prêtes pour la prospection ou déjà en suivi.</p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            <div className="flex flex-col gap-2">
              <span className={fieldLabel}>Pertinence</span>
              {(["EXTREMELY", "VERY", "MEDIUM"] as const).map((r) => (
                <div key={r} className="flex items-center gap-2 text-sm">
                  <span className={`${pill} w-36 shrink-0 justify-start ${companyRelevanceColors[r].bg} ${companyRelevanceColors[r].text}`}>{companyRelevanceLabels[r]}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className={`block h-full rounded-full ${companyRelevanceColors[r].dot}`} style={{ width: `${pct(prep.readyByRelevance[r] ?? 0, prep.ready)}%` }} />
                  </span>
                  <span data-stat={`ready-relevance-${r}`} className="w-12 text-right font-semibold tabular-nums">{n(prep.readyByRelevance[r] ?? 0)}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <span className={fieldLabel}>Plateforme</span>
              {prep.readyByCms.length === 0 && <span className="text-sm text-slate-400">Aucune fiche complète pour l&apos;instant.</span>}
              {prep.readyByCms.map((c) => (
                <div key={c.k} className="flex items-center gap-2 text-sm">
                  <span className="w-28 shrink-0 truncate text-slate-700">{cmsName(c.k)}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-blue-900/70" style={{ width: `${pct(c.n, prep.ready)}%` }} />
                  </span>
                  <span data-stat={`ready-cms-${c.k}`} className="w-12 text-right font-semibold tabular-nums">{n(c.n)}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <span className={fieldLabel}>Étape</span>
              {(() => {
                const prospects = (["TO_CONTACT", "TO_CALL", "ON_HOLD"] as const).reduce((sum, k) => sum + (prep.readyByStatus[k] ?? 0), 0);
                const rows: [string, string, number][] = [
                  ["PROSPECT", "Prospects prêts", prospects],
                  ...(["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "DEPLOYMENT", "LOST"] as const).map((k) => [k, pipelineStatusLabels[k], prep.readyByStatus[k] ?? 0] as [string, string, number]),
                ];
                return rows.map(([k, label, v]) => (
                  <div key={k} className="flex items-center gap-2 text-sm">
                    <span className="w-36 shrink-0 truncate text-slate-700">{label}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className="block h-full rounded-full bg-emerald-500/70" style={{ width: `${pct(v, prep.ready)}%` }} />
                    </span>
                    <span data-stat={`ready-status-${k}`} className="w-12 text-right font-semibold tabular-nums">{n(v)}</span>
                  </div>
                ));
              })()}
            </div>
          </div>
        </section>

        <section id="en-cours" className={`${card} flex scroll-mt-24 flex-col gap-5 p-5`}>
          <div>
            <h2 className={sectionTitle}>En cours de traitement · {n(prep.progress)} fiches à compléter</h2>
            <p className="text-sm text-slate-500">Hors « Peu ». Une fiche peut cumuler plusieurs manques : les lignes ci-dessous se comptent chacune à part.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left">
                  <th className={`${fieldLabel} py-2`}>Ce qui manque</th>
                  <th className={`${fieldLabel} py-2 text-right`}>Fiches</th>
                  <th className={`${fieldLabel} py-2 pl-6`}>Où le régler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2 font-medium text-slate-800">Pertinence</td>
                  <td className="py-2 text-right"><Num stat="miss-relevance" v={prep.missing.noRelevance} href="/companies?relevance=none" /></td>
                  <td className="py-2 pl-6 text-slate-500"><Link href="/tri" className="underline">Tri</Link> (onglets Shopify, PrestaShop, Autres)</td>
                </tr>
                <tr>
                  <td className="py-2 font-medium text-slate-800">Contacts (2 emails et 1 mobile, pas encore prospectées)</td>
                  <td className="py-2 text-right"><Num stat="miss-contacts" v={prep.missing.noContacts} href="/tri?mode=contacts" /></td>
                  <td className="py-2 pl-6 text-slate-500"><Link href="/tri?mode=contacts" className="underline">Tri › À contacter</Link></td>
                </tr>
                <tr>
                  <td className="py-2 font-medium text-slate-800">Plateforme (CMS)</td>
                  <td className="py-2 text-right"><Num stat="miss-cms" v={prep.missing.noCms} href="/companies?cms=none&pipeline=1" /></td>
                  <td className="py-2 pl-6 text-slate-500">
                    {n(prep.missing.noCmsSite)} ont un site (détection automatique) · {n(prep.missing.noCms - prep.missing.noCmsSite)} sans site : à renseigner à la main
                  </td>
                </tr>
                <tr>
                  <td className="py-2 font-medium text-slate-800">Secteur</td>
                  <td className="py-2 text-right"><span data-stat="miss-sector" className="font-semibold tabular-nums">{n(prep.missing.noSector)}</span></td>
                  <td className="py-2 pl-6 text-slate-500">Rempli par l&apos;annuaire des entreprises quand le SIREN est connu</td>
                </tr>
                <tr>
                  <td className="py-2 font-medium text-slate-800">Site web</td>
                  <td className="py-2 text-right"><span data-stat="miss-site" className="font-semibold tabular-nums">{n(prep.missing.noSite)}</span></td>
                  <td className="py-2 pl-6 text-slate-500">À ajouter sur la fiche (sans site, pas de plateforme ni de catalogue)</td>
                </tr>
              </tbody>
            </table>
          </div>
          {prep.analysisPending > 0 && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
              <span data-stat="analysis-pending" className="font-semibold">{n(prep.analysisPending)}</span> fiche(s) attendent l&apos;analyse automatique de leur site (plateforme, catalogue) : elle avance quand tu ouvres la liste des entreprises ou le Tri, et chaque nuit.
            </p>
          )}
          <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-slate-700">À traiter</h3>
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
        </div>        </section>

        <section id="a-contacter" className={`${card} flex scroll-mt-24 flex-col gap-3 p-5`} data-testid="to-contact-activity">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={sectionTitle}>Tri › À contacter : travail fait</h2>
            <Link href="/tri?mode=contacts" className="text-sm font-semibold text-blue-800 hover:underline">
              Ouvrir À contacter →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-2" />
                  {AC_PERIODS.map((p) => (
                    <th key={p.key} className={`${fieldLabel} py-2 text-right`}>
                      {p.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {AC_ROWS.map((r) => (
                  <tr key={r.k}>
                    <td title={r.hint} className={`py-2 ${r.sub ? "pl-4 text-xs text-slate-500" : "font-medium text-slate-800"}`}>
                      {r.label}
                    </td>
                    {toContact.map((s, i) => (
                      <td key={AC_PERIODS[i].key} data-stat={`ac-${r.k}-${AC_PERIODS[i].key}`} className={`py-2 text-right tabular-nums ${r.sub ? "text-xs text-slate-500" : "font-semibold text-slate-900"}`}>
                        {s[r.k] ? n(s[r.k]) : "·"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="peu" className={`${card} flex scroll-mt-24 flex-col gap-4 p-5`}>
          <div>
            <h2 className={sectionTitle}>En « Peu » · {n(prep.low)} fiches hors pipeline</h2>
            <p className="text-sm text-slate-500">Pas dans la prospection, pas dans les chiffres. Tu peux les sortir du CRM d&apos;un coup.</p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <span className={fieldLabel}>Par plateforme</span>
              {prep.lowByCms.length === 0 && <span className="text-sm text-slate-400">Aucune fiche « Peu ».</span>}
              {prep.lowByCms.map((c) => (
                <div key={c.k} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-700">{cmsName(c.k)}</span>
                  <Num stat={`low-cms-${c.k}`} v={c.n} href={`/companies?relevance=LOW&cms=${c.k}`} />
                </div>
              ))}
              <p className="mt-1 text-xs text-slate-500">
                <Link href="/companies?relevance=LOW" className="underline">Voir toutes les fiches « Peu »</Link>
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <span className={fieldLabel}>Quelques-unes</span>
              {prep.lowSample.map((c) => (
                <Link key={c.id} href={`/companies/${c.id}`} className="truncate text-sm text-slate-700 hover:underline">
                  {c.name}
                  {c.cms && <span className="text-slate-400"> · {cmsName(c.cms)}</span>}
                </Link>
              ))}
              {prep.lowSample.length === 0 && <span className="text-sm text-slate-400">Rien à supprimer.</span>}
            </div>
          </div>
          <p className="text-sm text-slate-600">
            <span data-stat="low-deletable" className="font-semibold">{n(prep.lowDeletable)}</span> à supprimer · <span data-stat="low-kept" className="font-semibold">{n(prep.lowKept)}</span> gardées (en suivi client : démo planifiée et après).
          </p>
          {canDelete ? <LowCleanup deletable={prep.lowDeletable} kept={prep.lowKept} /> : <p className="text-xs text-slate-500">La suppression est réservée aux administrateurs.</p>}
        </section>

        <h2 className="-mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Toutes les fiches, en détail</h2>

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
