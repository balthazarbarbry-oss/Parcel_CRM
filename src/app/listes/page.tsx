import Link from "next/link";
import { redirect } from "next/navigation";
import { endOfDay, format, startOfDay, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import { Target } from "lucide-react";
import { currentUser } from "@/lib/currentUser";
import { byCycleOrder, categoryCounts, loadCycleRows, lookalikes, type CycleRow } from "@/lib/cycleData";
import { CycleListTable, type ListRow } from "@/components/CycleListTable";
import { LaunchListSession } from "@/components/LaunchListSession";
import { SpaceNav } from "@/components/SpaceNav";
import { stageDef, stageLabel } from "@/lib/salesCycle";
import { rerouteDueFor } from "@/lib/reroute";
import { refreshTiers } from "@/lib/tier";
import { todayObjective } from "@/lib/weekly";
import { startReady } from "@/lib/triExit";
import { TIER_COLORS, TIER_HINTS, TIER_LABELS, TIERS } from "@/lib/tierRules";
import type { Channel } from "@/lib/outcomes";
import { calendarEntryTypeLabels, companyCmsLabels, isProspectStatus, pipelineStatusLabels } from "@/lib/labels";
import type { CalendarEntryType } from "@/generated/prisma";

export const dynamic = "force-dynamic";

const TODAY = "jour";
/** Liste des prospects qui ressemblent à nos clients (même catégorie, plateforme, taille). */
const LIKE = "comme-nos-clients";
/** Fiches fraîchement sorties du Tri › À contacter (NEW_DAYS derniers jours), les dernières d'abord. */
const NEW = "nouvelles";
const NEW_DAYS = 14;
/** Top Targets : fiches cochées « Top Target », où qu'elles en soient (filtrables par CMS et par secteur). */
const TOP = "top-targets";
const NO_CMS = "inconnu";
const MAX_ROWS = 150;

const CHANNELS: [Channel, string][] = [
  ["CALL", "Appels"],
  ["EMAIL", "Mails"],
  ["LINKEDIN", "LinkedIn"],
  ["WHATSAPP", "WhatsApp"],
];

function toListRow(r: CycleRow, like?: { client: string } | null): ListRow {
  const todayStart = startOfDay(new Date()).getTime();
  const late = !!r.task && r.task.date.getTime() < todayStart;
  return {
    id: r.id,
    name: r.name,
    website: r.website,
    city: r.city,
    category: r.category,
    tier: r.tier,
    namedDecider: r.namedDecider,
    lookalike: like?.client ?? null,
    relevance: r.relevance,
    stage: r.stage,
    step: r.step,
    // Hors schéma (Top Targets) : le statut après la démo, sinon le type de la tâche prévue.
    stageLabel: r.stage ? stageLabel(r.step) : !isProspectStatus(r.status) ? pipelineStatusLabels[r.status] : r.task ? calendarEntryTypeLabels[r.task.type as CalendarEntryType] : null,
    channel: r.stage ? stageDef(r.stage).channel : null,
    when: r.snoozedUntil
      ? `En pause jusqu'au ${format(r.snoozedUntil, "d MMM", { locale: fr })}`
      : !r.task
      ? isProspectStatus(r.status)
        ? "À démarrer"
        : ""
      : late
        ? `En retard (${format(r.task.date, "EEE d MMM", { locale: fr })})`
        : r.task.date > endOfDay(new Date())
          ? `Prévue ${format(r.task.date, "EEE d MMM", { locale: fr })}`
          : "Aujourd'hui",
    late,
    tries: r.task?.type === "CALL" ? r.task.followUpNumber : 0,
    contact: r.contact,
  };
}

/**
 * Page d'accueil des Sales : les listes à prospecter. Une liste par secteur (on garde les mêmes arguments d'un appel à l'autre)
 * et « Tâches du jour » (les étapes datées d'aujourd'hui et en retard). Toutes les entreprises de la liste sont visibles d'un coup.
 */
export default async function ListesPage({ searchParams }: { searchParams: Promise<{ liste?: string; canal?: string; who?: string; cms?: string; secteur?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/login");
  const restricted = user.role === "RESTRICTED";
  const scope = !restricted && sp.who === "all" ? "all" : "mine";
  await refreshTiers();
  // Tâches devenues impossibles sur leur canal (appel sans numéro, mail sans adresse) : elles changent de canal avant d'être comptées.
  await rerouteDueFor(scope === "all" ? {} : { OR: [{ ownerId: user.uid }, { ownerId: null }] });
  // Fiches sorties du Tri dont le cycle n'a pas encore démarré (« Terminé » d'avant cette version, contact ajouté hors Tri) : J0 aujourd'hui.
  await startReady(scope === "all" ? {} : { OR: [{ assignedToId: user.uid }, { assignedToId: null }] }, user.uid);
  const [rows, targets, goal] = await Promise.all([
    loadCycleRows({ userId: user.uid, scope }),
    loadCycleRows({ userId: user.uid, scope, targets: true }),
    todayObjective(user).catch(() => null),
  ]);
  const tierCount = (t: string) => rows.filter((r) => r.tier === t && !r.snoozedUntil).length;
  const due = rows.filter((r) => r.due);
  const todays = due.filter((r) => r.task && (scope === "all" || !r.task.ownerId || r.task.ownerId === user.uid));
  const sectors = categoryCounts(due);
  const like = await lookalikes(due);
  const likeRows = due.filter((r) => like.has(r.id)).sort((a, b) => like.get(b.id)!.score - like.get(a.id)!.score || byCycleOrder(a, b));
  const since = subDays(new Date(), NEW_DAYS);
  const newRows = rows.filter((r) => r.readyAt && r.readyAt >= since).sort((a, b) => b.readyAt!.getTime() - a.readyAt!.getTime());
  const liste =
    sp.liste === TODAY || sp.liste === NEW || sp.liste === TOP || (sp.liste === LIKE && likeRows.length) || sectors.some((s) => s.category === sp.liste)
      ? sp.liste!
      : todays.length || !sectors.length
        ? TODAY
        : sectors[0].category;
  const canal = CHANNELS.find(([c]) => c === sp.canal)?.[0] ?? null;
  const cms = liste === TOP ? (sp.cms ?? null) : null;
  const secteur = liste === TOP ? (sp.secteur ?? null) : null;
  const cmsOf = (r: CycleRow) => r.cms ?? NO_CMS;
  const topRows = targets.filter((r) => (!cms || cmsOf(r) === cms) && (!secteur || r.category === secteur)).sort(byCycleOrder);
  const inList =
    liste === TOP ? topRows : liste === LIKE ? likeRows : liste === NEW ? newRows : (liste === TODAY ? todays : due.filter((r) => r.category === liste)).sort(byCycleOrder);
  const shown = inList.filter((r) => !canal || (r.stage && stageDef(r.stage).channel === canal));
  const special = [TODAY, LIKE, NEW, TOP].includes(liste);
  const waiting = special ? 0 : rows.filter((r) => r.category === liste && !r.due && !r.snoozedUntil && r.stage && r.tier !== "C").length;
  const paused = special ? 0 : rows.filter((r) => r.category === liste && r.snoozedUntil).length;
  const href = (p: { liste?: string; canal?: string | null; who?: string; cms?: string | null; secteur?: string | null }) => {
    const q = new URLSearchParams();
    q.set("liste", p.liste ?? liste);
    const c = p.canal === undefined ? canal : p.canal;
    if (c) q.set("canal", c);
    if ((p.liste ?? liste) === TOP) {
      const m = p.cms === undefined ? cms : p.cms;
      const s = p.secteur === undefined ? secteur : p.secteur;
      if (m) q.set("cms", m);
      if (s) q.set("secteur", s);
    }
    if ((p.who ?? scope) === "all") q.set("who", "all");
    return `/listes?${q}`;
  };
  // Lancer la liste par canal : les trois canaux tournent en parallèle, chaque bouton prend les fiches joignables sur son canal.
  const idsAt = (c: Channel) => inList.filter((r) => r.reach[c]).map((r) => r.id);
  const count = (c: Channel) => idsAt(c).length;
  const cmsChips = [...new Set(targets.map(cmsOf))].map((v) => ({ v, label: v === NO_CMS ? "CMS inconnu" : companyCmsLabels[v as keyof typeof companyCmsLabels], n: targets.filter((r) => cmsOf(r) === v).length }));
  const sectorChips = categoryCounts(targets).map((x) => ({ v: x.category, label: x.category, n: x.n }));
  const launchIds = { CALL: idsAt("CALL"), EMAIL: idsAt("EMAIL"), LINKEDIN: idsAt("LINKEDIN"), WHATSAPP: idsAt("WHATSAPP") };

  return (
    <div className="flex flex-col gap-4">
      <SpaceNav space="listes" />
      {/* Une seule ligne : objectif du jour et niveaux A/B/C (leur sens au survol). */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-tight" title="Une liste par secteur : les mêmes arguments d'un appel à l'autre. Le cycle de vente pose l'étape suivante tout seul.">
          Prospection
        </h1>
        {goal && goal.calls + goal.mails > 0 && (
          <Link href="/semaine" title="Objectif du jour · Pilotage › Prospection" className="text-sm tabular-nums text-slate-600 hover:text-blue-800" data-testid="lists-goal">
            🎯 <strong className="text-slate-900">{goal.callsDone}</strong>/{goal.calls} appels · <strong className="text-slate-900">{goal.mailsDone}</strong>/{goal.mails} mails
          </Link>
        )}
        <p className="flex items-center gap-2 text-xs text-slate-600" data-testid="tier-counts">
          {TIERS.map((t) => (
            <span key={t} title={`${TIER_LABELS[t]} : ${TIER_HINTS[t]}`} className="inline-flex items-center gap-1 tabular-nums">
              <span className={`rounded px-1.5 py-0.5 font-bold ${TIER_COLORS[t]}`}>{t}</span>
              {tierCount(t).toLocaleString("fr-FR")}
            </span>
          ))}
        </p>
        {!restricted && (
          <nav className="ml-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm">
            {(["mine", "all"] as const).map((w) => (
              <Link key={w} href={href({ who: w })} className={`rounded-md px-3 py-1.5 font-medium ${w === scope ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                {w === "mine" ? "Mes listes" : "Toute l'équipe"}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Téléphone : les listes défilent sur une ligne au-dessus des fiches. */}
        <nav aria-label="Listes" className="flex gap-1 self-start rounded-xl border border-slate-200 bg-white p-2 text-sm max-md:w-full max-md:overflow-x-auto md:flex-col" data-testid="lists-nav">
          <Link
            href={href({ liste: TODAY, canal: null })}
            aria-current={liste === TODAY ? "page" : undefined}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold ${liste === TODAY ? "bg-brand text-on-brand" : "text-slate-800 hover:bg-slate-100"}`}
          >
            📅 Tâches du jour <span className={liste === TODAY ? "text-blue-200" : "text-slate-400"}>{todays.length}</span>
          </Link>
          <Link
            href={href({ liste: TOP, canal: null, cms: null, secteur: null })}
            aria-current={liste === TOP ? "page" : undefined}
            title="Entreprises cochées « Top Target » sur leur fiche, où qu'elles en soient"
            className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold ${liste === TOP ? "bg-red-600 text-white" : "text-red-700 hover:bg-red-50"}`}
            data-testid="list-top-targets"
          >
            <span className="inline-flex items-center gap-1.5">
              <Target aria-hidden className="h-4 w-4" /> Top Targets
            </span>
            <span className={liste === TOP ? "text-red-100" : "text-red-300"}>{targets.length}</span>
          </Link>
          <Link
            href={href({ liste: NEW, canal: null })}
            aria-current={liste === NEW ? "page" : undefined}
            title={`Fiches sorties du Tri › À contacter ces ${NEW_DAYS} derniers jours (« Terminé », ou 2 emails et 1 mobile trouvés), les dernières d'abord`}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold ${liste === NEW ? "bg-brand text-on-brand" : "text-slate-800 hover:bg-slate-100"}`}
            data-testid="list-new"
          >
            🆕 Nouvelles <span className={liste === NEW ? "text-blue-200" : "text-slate-400"}>{newRows.length}</span>
          </Link>
          {likeRows.length > 0 && (
            <Link
              href={href({ liste: LIKE, canal: null })}
              aria-current={liste === LIKE ? "page" : undefined}
              title="Prospects du même secteur, de la même plateforme et de taille comparable à nos clients en test, en pilote ou déployés"
              className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold ${liste === LIKE ? "bg-brand text-on-brand" : "text-slate-800 hover:bg-slate-100"}`}
              data-testid="list-lookalikes"
            >
              ⭐ Comme nos clients <span className={liste === LIKE ? "text-blue-200" : "text-slate-400"}>{likeRows.length}</span>
            </Link>
          )}
          <p className="mt-2 px-3 text-xs font-semibold uppercase tracking-wide text-slate-500 max-md:hidden">Par secteur</p>
          {sectors.map((s) => (
            <Link
              key={s.category}
              href={href({ liste: s.category, canal: null })}
              aria-current={liste === s.category ? "page" : undefined}
              className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 ${liste === s.category ? "bg-blue-950 font-semibold text-white" : "text-slate-700 hover:bg-slate-100"}`}
            >
              <span className="truncate">{s.category}</span>
              <span className={liste === s.category ? "text-blue-200" : "text-slate-400"}>{s.n}</span>
            </Link>
          ))}
          {!sectors.length && <p className="px-3 py-2 text-slate-500">Aucune entreprise à prospecter.</p>}
        </nav>

        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-lg font-semibold">{liste === TODAY ? "Tâches du jour" : liste === TOP ? "Top Targets" : liste === LIKE ? "Comme nos clients" : liste === NEW ? `Nouvelles (sorties du Tri, ${NEW_DAYS} j)` : liste}</h2>
            <LaunchListSession
              ids={launchIds}
              chips={[
                { channel: null, label: "Tout", href: href({ canal: null }), on: !canal, n: inList.length },
                ...CHANNELS.map(([c, label]) => ({ channel: c, label, href: href({ canal: c }), on: canal === c, n: count(c) })),
              ]}
            />
          </div>
          {liste === TOP && targets.length > 0 && (
            <div className="flex flex-col gap-1.5 text-sm" data-testid="top-filters">
              {(
                [
                  ["CMS", "cms", cms, cmsChips],
                  ["Secteur", "secteur", secteur, sectorChips],
                ] as const
              ).map(([title, key, value, chips]) => (
                <div key={key} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-16 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</span>
                  {[{ v: null, label: "Tous", n: targets.length }, ...chips].map((c) => (
                    <Link
                      key={c.v ?? ""}
                      href={href({ [key]: c.v })}
                      aria-current={value === c.v ? "true" : undefined}
                      data-filter={`${key}:${c.v ?? ""}`}
                      className={`rounded-full border border-black/10 px-3 py-1 font-medium ${value === c.v ? "bg-brand text-on-brand" : "bg-white text-slate-600 hover:bg-slate-100"}`}
                    >
                      {c.label} <span className="opacity-60">{c.n}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          )}
          {liste === TOP && !targets.length && (
            <p className="rounded-xl border border-dashed border-red-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
              Aucune Top Target : coche « Top Target » en haut à droite d&apos;une fiche entreprise.
            </p>
          )}
          {(waiting > 0 || paused > 0) && (
            <p className="text-xs text-slate-500">
              {waiting > 0 && `${waiting} autre(s) attendent leur prochaine étape. `}
              {paused > 0 && `${paused} en pause (pas intéressé ou fin de cycle), de retour en Cold call au bout de 3 semaines.`}
            </p>
          )}
          {!(liste === TOP && !targets.length) && (
            <CycleListTable rows={shown.slice(0, MAX_ROWS).map((r) => toListRow(r, like.get(r.id)))} showCategory={liste === TODAY || liste === LIKE || liste === NEW || liste === TOP} stay={liste === TOP} />
          )}
          {shown.length > MAX_ROWS && <p className="text-xs text-slate-500">{MAX_ROWS} premières sur {shown.length} : la suite apparaît au fur et à mesure.</p>}
        </section>
      </div>
    </div>
  );
}
