import Link from "next/link";
import { redirect } from "next/navigation";
import { endOfDay, format, startOfDay, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import { currentUser } from "@/lib/currentUser";
import { byCycleOrder, categoryCounts, loadCycleRows, type CycleRow } from "@/lib/cycleData";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import { CycleListTable, type ListRow } from "@/components/CycleListTable";
import { LaunchListSession } from "@/components/LaunchListSession";
import { SpaceNav } from "@/components/SpaceNav";
import { TierPill } from "@/components/TierPill";
import { stageDef } from "@/lib/salesCycle";
import { rerouteDueFor } from "@/lib/reroute";
import { refreshTiers } from "@/lib/tier";
import { todayObjective } from "@/lib/weekly";
import { markNoTierReady, startReady } from "@/lib/triExit";
import { NO_TIER_LABEL, TIER_LABELS, TIER_NAMES, TIERS, isTier } from "@/lib/tierRules";
import type { Channel } from "@/lib/outcomes";
import { isProspectStatus } from "@/lib/labels";
import { callTone, recentCalls } from "@/lib/callMarks";
import { field } from "@/lib/ui";

export const metadata = { title: "À prospecter" };

// Listes : Tiers recalculés et étapes impossibles retirées à l'ouverture, actions en lot : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

/** Fiches fraîchement sorties du Tri › À contacter (NEW_DAYS derniers jours), les dernières d'abord. */
const NEW = "nouvelles";
const NEW_DAYS = 14;
/** Fiches sans Tier : leur CA est à vérifier à la main sur Pappers. */
const NO_CA = "ca-non-indique";
const MAX_ROWS = 150;

const CHANNELS: [Channel, string][] = [
  ["CALL", "Appels"],
  ["EMAIL", "Mails"],
  ["LINKEDIN", "LinkedIn"],
  ["WHATSAPP", "WhatsApp"],
];

function toListRow(r: CycleRow, calls: Awaited<ReturnType<typeof recentCalls>>): ListRow {
  const late = !!r.task && r.task.date.getTime() < startOfDay(new Date()).getTime();
  return {
    id: r.id,
    name: r.name,
    website: r.website,
    city: r.city,
    category: r.category,
    tier: r.tier,
    namedDecider: r.namedDecider,
    tone: callTone(calls, r.id),
    relevance: r.relevance,
    stage: r.stage,
    step: r.step,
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
    contact: r.contact,
  };
}

/**
 * Page d'accueil des Sales : les listes à prospecter. Une liste par secteur (on garde les mêmes arguments d'un appel à l'autre), les fiches
 * fraîchement sorties du Tri, et celles sans Tier. Filtrées par Tier ; toutes les entreprises de la liste sont visibles d'un coup, chaque ligne
 * à la couleur de ce qu'il reste à faire au téléphone (callTone).
 */
export default async function ListesPage({ searchParams }: { searchParams: Promise<{ liste?: string; canal?: string; who?: string; tier?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/login");
  const restricted = user.role === "RESTRICTED";
  const scope = !restricted && sp.who === "all" ? "all" : "mine";
  const tier = isTier(sp.tier) ? sp.tier : null;
  await refreshTiers();
  // Tâches devenues impossibles sur leur canal (appel sans numéro, mail sans adresse) : elles changent de canal avant d'être comptées.
  await rerouteDueFor(scope === "all" ? {} : { OR: [{ ownerId: user.uid }, { ownerId: null }] });
  // Fiches sorties du Tri dont le cycle n'a pas encore démarré (« Terminé » d'avant cette version, contact ajouté hors Tri), et fiches sans
  // Tier qui ont assez de contacts : J0 aujourd'hui.
  const readyScope = scope === "all" ? {} : { OR: [{ assignedToId: user.uid }, { assignedToId: null }] };
  if (!restricted) await markNoTierReady(readyScope);
  await startReady(readyScope, user.uid);
  const [rows, noTier, goal] = await Promise.all([
    loadCycleRows({ userId: user.uid, scope }),
    loadCycleRows({ userId: user.uid, scope, noTier: true }),
    todayObjective(user).catch(() => null),
  ]);
  const inTier = (r: CycleRow) => (tier ? r.tier === tier : !!r.tier);
  const tierCount = (t: string) => rows.filter((r) => r.tier === t && !r.snoozedUntil).length;
  const due = rows.filter((r) => r.due && inTier(r));
  const sectors = categoryCounts(due);
  const since = subDays(new Date(), NEW_DAYS);
  const newRows = rows.filter((r) => inTier(r) && r.readyAt && r.readyAt >= since).sort((a, b) => b.readyAt!.getTime() - a.readyAt!.getTime());
  const liste = sp.liste === NEW || sp.liste === NO_CA || sectors.some((s) => s.category === sp.liste) ? sp.liste! : (sectors[0]?.category ?? NEW);
  const special = liste === NEW || liste === NO_CA;
  const canal = CHANNELS.find(([c]) => c === sp.canal)?.[0] ?? null;
  const inList = liste === NO_CA ? [...noTier].sort(byCycleOrder) : liste === NEW ? newRows : due.filter((r) => r.category === liste).sort(byCycleOrder);
  const shown = inList.filter((r) => !canal || (r.stage && stageDef(r.stage).channel === canal));
  const waiting = special ? 0 : rows.filter((r) => inTier(r) && r.category === liste && !r.due && !r.snoozedUntil && r.stage).length;
  const paused = special ? 0 : rows.filter((r) => inTier(r) && r.category === liste && r.snoozedUntil).length;
  const href = (p: { liste?: string; canal?: string | null }) => {
    const q = new URLSearchParams();
    q.set("liste", p.liste ?? liste);
    const c = p.canal === undefined ? canal : p.canal;
    if (c) q.set("canal", c);
    if (tier) q.set("tier", tier);
    if (scope === "all") q.set("who", "all");
    return `/listes?${q}`;
  };
  // Lancer la liste par canal : les canaux tournent en parallèle, chaque bouton prend les fiches joignables sur son canal.
  const idsAt = (c: Channel) => inList.filter((r) => r.reach[c]).map((r) => r.id);
  const count = (c: Channel) => idsAt(c).length;
  const launchIds = { CALL: idsAt("CALL"), EMAIL: idsAt("EMAIL"), LINKEDIN: idsAt("LINKEDIN"), WHATSAPP: idsAt("WHATSAPP") };
  const visible = shown.slice(0, MAX_ROWS);
  const calls = await recentCalls(visible.map((r) => r.id));
  const navItem = (on: boolean) => `flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 font-semibold ${on ? "bg-brand text-on-brand" : "text-slate-800 hover:bg-slate-100"}`;
  const navCount = (on: boolean) => (on ? "opacity-60" : "text-slate-400");

  return (
    <div className="flex flex-col gap-4">
      <SpaceNav space="listes" />
      {/* Une seule ligne : objectif du jour, effectifs par Tier, puis les deux filtres de la page. */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-tight" title="Une liste par secteur : les mêmes arguments d'un appel à l'autre. Le cycle de vente pose l'étape suivante tout seul.">
          À prospecter
        </h1>
        {goal && goal.calls + goal.mails > 0 && (
          <Link href="/semaine" title="Objectif du jour · Pilotage › Prospection" className="text-sm tabular-nums text-slate-600 hover:text-blue-800" data-testid="lists-goal">
            <strong className="text-slate-900">{goal.callsDone}</strong>/{goal.calls} appels · <strong className="text-slate-900">{goal.mailsDone}</strong>/{goal.mails} mails
          </Link>
        )}
        <p className="flex items-center gap-2 text-xs text-slate-600" data-testid="tier-counts">
          {TIERS.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 tabular-nums">
              <TierPill tier={t} />
              {tierCount(t).toLocaleString("fr-FR")}
            </span>
          ))}
        </p>
        <AutoFilterForm key={`${tier}|${scope}`} className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto [&>*]:min-w-0">
          <input type="hidden" name="liste" value={liste} />
          {canal && <input type="hidden" name="canal" value={canal} />}
          <select name="tier" defaultValue={tier ?? ""} aria-label="Tier" className={field} data-testid="list-tier-filter">
            <option value="">Tous les Tiers</option>
            {TIERS.map((t) => (
              <option key={t} value={t}>
                {TIER_NAMES[t]} · {TIER_LABELS[t]}
              </option>
            ))}
          </select>
          {!restricted && (
            <select name="who" defaultValue={scope === "all" ? "all" : ""} aria-label="Listes" className={field} data-testid="list-scope">
              <option value="">Mes listes</option>
              <option value="all">Toutes listes</option>
            </select>
          )}
        </AutoFilterForm>
      </header>

      <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Téléphone : les listes défilent sur une ligne au-dessus des fiches. */}
        <nav aria-label="Listes" className="flex gap-1 self-start rounded-xl border border-slate-200 bg-white p-2 text-sm max-md:w-full max-md:overflow-x-auto md:flex-col" data-testid="lists-nav">
          <Link
            href={href({ liste: NEW, canal: null })}
            aria-current={liste === NEW ? "page" : undefined}
            title={`Fiches sorties du Tri › À contacter ces ${NEW_DAYS} derniers jours (« Terminé », ou 2 emails et 1 mobile trouvés), les dernières d'abord`}
            className={navItem(liste === NEW)}
            data-testid="list-new"
          >
            Nouvelles <span className={navCount(liste === NEW)}>{newRows.length}</span>
          </Link>
          <Link
            href={href({ liste: NO_CA, canal: null })}
            aria-current={liste === NO_CA ? "page" : undefined}
            title="Fiches sans chiffre d'affaires, donc sans Tier : à vérifier sur Pappers"
            className={navItem(liste === NO_CA)}
            data-testid="list-no-ca"
          >
            {NO_TIER_LABEL} <span className={navCount(liste === NO_CA)}>{noTier.length}</span>
          </Link>
          <p className="mt-2 px-3 text-xs font-semibold uppercase tracking-wide text-slate-500 max-md:hidden">Par secteur</p>
          {sectors.map((s) => (
            <Link
              key={s.category}
              href={href({ liste: s.category, canal: null })}
              aria-current={liste === s.category ? "page" : undefined}
              className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 ${liste === s.category ? "bg-brand font-semibold text-on-brand" : "text-slate-700 hover:bg-slate-100"}`}
            >
              <span className="truncate">{s.category}</span>
              <span className={navCount(liste === s.category)}>{s.n}</span>
            </Link>
          ))}
          {!sectors.length && <p className="px-3 py-2 text-slate-500">Aucune entreprise à prospecter.</p>}
        </nav>

        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="text-lg font-semibold">{liste === NEW ? `Nouvelles (sorties du Tri, ${NEW_DAYS} j)` : liste === NO_CA ? NO_TIER_LABEL : liste}</h2>
          <LaunchListSession
            ids={launchIds}
            chips={[
              { channel: null, label: "Tout", href: href({ canal: null }), on: !canal, n: inList.length },
              ...CHANNELS.map(([c, label]) => ({ channel: c, label, href: href({ canal: c }), on: canal === c, n: count(c) })),
            ]}
          />
          {liste === NO_CA && <p className="text-sm text-slate-600">Pas de CA, pas de Tier : colle le lien Pappers, la fiche se met à jour et rejoint son Tier si un CA est publié.</p>}
          {(waiting > 0 || paused > 0) && (
            <p className="text-xs text-slate-500">
              Pas dans la liste aujourd&apos;hui :{" "}
              {[
                waiting > 0 && `${waiting} fiche${waiting > 1 ? "s" : ""} dont la prochaine action est prévue un autre jour`,
                paused > 0 && `${paused} en pause 3 semaines (pas intéressé, ou cycle terminé sans réponse) avant de repartir en Cold call`,
              ]
                .filter(Boolean)
                .join(" · ")}
              .
            </p>
          )}
          <CycleListTable rows={visible.map((r) => toListRow(r, calls))} showCategory={special} pappers={liste === NO_CA} />
          {shown.length > MAX_ROWS && <p className="text-xs text-slate-500">{MAX_ROWS} premières sur {shown.length} : la suite apparaît au fur et à mesure.</p>}
        </section>
      </div>
    </div>
  );
}
