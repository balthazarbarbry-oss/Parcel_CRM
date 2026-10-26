import Link from "next/link";
import { redirect } from "next/navigation";
import { endOfDay, format, startOfDay, subDays } from "date-fns";
import { fr } from "date-fns/locale";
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

export const dynamic = "force-dynamic";

const TODAY = "jour";
/** Liste des prospects qui ressemblent à nos clients (même catégorie, plateforme, taille). */
const LIKE = "comme-nos-clients";
/** Fiches fraîchement sorties du Tri › À contacter (NEW_DAYS derniers jours), les dernières d'abord. */
const NEW = "nouvelles";
const NEW_DAYS = 14;
const MAX_ROWS = 150;

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-sm font-medium ${on ? "border-blue-950 bg-brand text-on-brand" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`;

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
    stageLabel: stageLabel(r.step),
    channel: r.stage ? stageDef(r.stage).channel : null,
    when: !r.task
      ? "À démarrer"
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
export default async function ListesPage({ searchParams }: { searchParams: Promise<{ liste?: string; canal?: string; who?: string }> }) {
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
  const [rows, goal] = await Promise.all([loadCycleRows({ userId: user.uid, scope }), todayObjective(user).catch(() => null)]);
  const tierCount = (t: string) => rows.filter((r) => r.tier === t && !r.snoozedUntil).length;
  const due = rows.filter((r) => r.due);
  const todays = due.filter((r) => r.task && (scope === "all" || !r.task.ownerId || r.task.ownerId === user.uid));
  const sectors = categoryCounts(due);
  const like = await lookalikes(due);
  const likeRows = due.filter((r) => like.has(r.id)).sort((a, b) => like.get(b.id)!.score - like.get(a.id)!.score || byCycleOrder(a, b));
  const since = subDays(new Date(), NEW_DAYS);
  const newRows = rows.filter((r) => r.readyAt && r.readyAt >= since).sort((a, b) => b.readyAt!.getTime() - a.readyAt!.getTime());
  const liste =
    sp.liste === TODAY || sp.liste === NEW || (sp.liste === LIKE && likeRows.length) || sectors.some((s) => s.category === sp.liste)
      ? sp.liste!
      : todays.length || !sectors.length
        ? TODAY
        : sectors[0].category;
  const canal = sp.canal === "CALL" || sp.canal === "EMAIL" || sp.canal === "LINKEDIN" || sp.canal === "WHATSAPP" ? sp.canal : null;
  const inList = liste === LIKE ? likeRows : liste === NEW ? newRows : (liste === TODAY ? todays : due.filter((r) => r.category === liste)).sort(byCycleOrder);
  const shown = inList.filter((r) => !canal || (r.stage && stageDef(r.stage).channel === canal));
  const waiting = liste === TODAY || liste === LIKE || liste === NEW ? 0 : rows.filter((r) => r.category === liste && !r.due && !r.snoozedUntil && r.stage && r.tier !== "C").length;
  const paused = liste === TODAY || liste === LIKE || liste === NEW ? 0 : rows.filter((r) => r.category === liste && r.snoozedUntil).length;
  const href = (p: { liste?: string; canal?: string | null; who?: string }) => {
    const q = new URLSearchParams();
    q.set("liste", p.liste ?? liste);
    const c = p.canal === undefined ? canal : p.canal;
    if (c) q.set("canal", c);
    if ((p.who ?? scope) === "all") q.set("who", "all");
    return `/listes?${q}`;
  };
  // Lancer la liste par canal : les trois canaux tournent en parallèle, chaque bouton prend les fiches joignables sur son canal.
  const idsAt = (c: Channel) => inList.filter((r) => r.reach[c]).map((r) => r.id);
  const count = (c: Channel) => idsAt(c).length;
  const launchIds = { CALL: idsAt("CALL"), EMAIL: idsAt("EMAIL"), LINKEDIN: idsAt("LINKEDIN"), WHATSAPP: idsAt("WHATSAPP") };

  return (
    <div className="flex flex-col gap-4">
      <SpaceNav space="listes" />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Prospection</h1>
          <p className="text-sm text-slate-500">Une liste par secteur : les mêmes arguments d&apos;un appel à l&apos;autre. Le cycle de vente pose l&apos;étape suivante tout seul.</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600" data-testid="tier-counts">
            {TIERS.map((t) => (
              <span key={t} title={TIER_HINTS[t]} className="inline-flex items-center gap-1">
                <span className={`rounded px-1.5 py-0.5 font-bold ${TIER_COLORS[t]}`}>{t}</span>
                {tierCount(t).toLocaleString("fr-FR")} {TIER_LABELS[t].toLowerCase()}
                {t !== "C" && <span className="text-slate-300">·</span>}
              </span>
            ))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!restricted && (
            <nav className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm">
              {(["mine", "all"] as const).map((w) => (
                <Link key={w} href={href({ who: w })} className={`rounded-md px-3 py-1.5 font-medium ${w === scope ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                  {w === "mine" ? "Mes listes" : "Toute l'équipe"}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>

      {goal && goal.calls + goal.mails > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="lists-goal">
          <span className="font-semibold text-slate-900">🎯 Aujourd&apos;hui</span>
          <span className="tabular-nums">
            <strong>{goal.callsDone}</strong> / {goal.calls} appels
          </span>
          <span className="tabular-nums">
            <strong>{goal.mailsDone}</strong> / {goal.mails} mails
          </span>
          <Link href="/semaine" className="ml-auto font-semibold text-blue-800 hover:underline">
            Ma semaine →
          </Link>
        </div>
      )}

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
            <h2 className="mr-2 text-lg font-semibold">{liste === TODAY ? "Tâches du jour" : liste === LIKE ? "Comme nos clients" : liste === NEW ? `Nouvelles (sorties du Tri, ${NEW_DAYS} j)` : liste}</h2>
            <Link href={href({ canal: null })} className={chip(!canal)}>Tout {inList.length}</Link>
            <Link href={href({ canal: "CALL" })} className={chip(canal === "CALL")}>Appels {count("CALL")}</Link>
            <Link href={href({ canal: "EMAIL" })} className={chip(canal === "EMAIL")}>Mails {count("EMAIL")}</Link>
            <Link href={href({ canal: "LINKEDIN" })} className={chip(canal === "LINKEDIN")}>LinkedIn {count("LINKEDIN")}</Link>
            <Link href={href({ canal: "WHATSAPP" })} className={chip(canal === "WHATSAPP")}>WhatsApp {count("WHATSAPP")}</Link>
          </div>
          <LaunchListSession ids={launchIds} />
          {(waiting > 0 || paused > 0) && (
            <p className="text-xs text-slate-500">
              {waiting > 0 && `${waiting} autre(s) attendent leur prochaine étape. `}
              {paused > 0 && `${paused} en pause (pas intéressé ou fin de cycle), de retour en Cold call au bout de 3 semaines.`}
            </p>
          )}
          <CycleListTable rows={shown.slice(0, MAX_ROWS).map((r) => toListRow(r, like.get(r.id)))} showCategory={liste === TODAY || liste === LIKE || liste === NEW} />
          {shown.length > MAX_ROWS && <p className="text-xs text-slate-500">{MAX_ROWS} premières sur {shown.length} : la suite apparaît au fur et à mesure.</p>}
        </section>
      </div>
    </div>
  );
}
