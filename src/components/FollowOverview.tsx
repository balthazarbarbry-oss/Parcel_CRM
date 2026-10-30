import Link from "next/link";
import { differenceInBusinessDays, endOfDay, format, formatDistanceToNowStrict, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { CHANNEL_ENTRY_TYPES } from "@/lib/outcomes";
import { calendarEntryTypeLabels, pipelineStatusLabels, pipelineStatusSolid } from "@/lib/labels";
import type { Prisma } from "@/generated/prisma";
import { STALE_DAYS, TRIAL_DECIDE_DAYS, TRIAL_STALE_DAYS } from "@/lib/staleDeals";
import { ClientCycleBoard } from "@/components/ClientCycleBoard";
import { cycleInputs } from "@/lib/clientCycle";

/**
 * « Clients » (/suivre) — vue d'ensemble : tous les clients de « Call de démo planifié » jusqu'au déploiement, sur la frise de leur Tier,
 * ou par étape (avec le dernier échange et ceux qui n'ont plus de nouvelles).
 */
export async function FollowOverview({ vue }: { vue?: string }) {
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  // Toute l'équipe voit tous les clients en suivi (chaque carte porte l'initiale de son responsable) ; un profil restreint ne voit que les siens.
  const mine: Prisma.CompanyWhereInput = restricted ? { assignedToId: user?.uid ?? "" } : {};
  const now = new Date();
  const today = startOfDay(now);

  const companies = await prisma.company.findMany({
    where: { AND: [{ status: { in: FOLLOW_STATUSES } }, IN_PIPELINE, mine] },
    take: 300,
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 },
      assignedTo: { select: { displayName: true } },
      calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1 },
      interactions: { orderBy: { date: "desc" }, take: 1 },
      // Depuis quand l'entreprise est « En test » (dernière entrée dans cette étape).
      statusChanges: { where: { status: "TESTING" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });

  const rows = companies.map((c) => {
    const next = c.calendarEntries[0] ?? null;
    const last = c.interactions[0] ?? null;
    const lastAt = last?.date ?? c.updatedAt;
    const idleDays = Math.floor((now.getTime() - lastAt.getTime()) / 86400000);
    const overdue = next ? next.date < today : false;
    const due = next ? next.date <= endOfDay(now) : false;
    // Sans tâche prévue et sans échange depuis une semaine (14 jours ouvrés en test, étape flottante) : le client risque d'être oublié.
    const testing = c.status === "TESTING";
    // En veille : silence voulu jusqu'au réveil (jamais « à relancer »).
    const stale = !next && c.status !== "STANDBY" && (testing ? differenceInBusinessDays(now, lastAt) >= TRIAL_STALE_DAYS : idleDays >= STALE_DAYS);
    // En test depuis trop longtemps : il faut trancher.
    const trialDays = testing && c.statusChanges[0] ? Math.floor((now.getTime() - c.statusChanges[0].createdAt.getTime()) / 86_400_000) : null;
    const decide = trialDays !== null && trialDays >= TRIAL_DECIDE_DAYS;
    return { c, next, last, lastAt, idleDays, overdue, due, stale, trialDays, decide };
  });

  const byStage = vue === "etapes";
  const cycleData = byStage ? null : await cycleInputs(companies.map((c) => c.id));
  const lateCount = rows.filter((r) => r.overdue).length;
  const todayCount = rows.filter((r) => r.due && !r.overdue).length;
  const staleCount = rows.filter((r) => r.stale).length;
  const decideCount = rows.filter((r) => r.decide).length;

  return (
    <div>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-5">
        <header className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>
              <strong className="text-slate-900">{rows.length}</strong> client{rows.length > 1 ? "s" : ""} en suivi
            </span>
            {lateCount > 0 && <span className="font-semibold text-red-600">{lateCount} en retard</span>}
            {todayCount > 0 && <span className="font-semibold text-sky-700">{todayCount} à traiter aujourd&apos;hui</span>}
            {staleCount > 0 && <span className="font-semibold text-amber-700">{staleCount} à relancer</span>}
            {decideCount > 0 && <span className="font-semibold text-rose-700">{decideCount} à trancher</span>}
          </p>
        </header>

        <p className="text-sm text-slate-600">
          Les clients en <strong>Call de démo planifié</strong> et après quittent « Prospecter » : leurs relances, appels et mails se traitent ici.
        </p>

        <nav aria-label="Vue" className="inline-flex w-fit gap-1 rounded-xl border border-black/10 bg-slate-50 p-1 text-sm font-semibold" data-testid="clients-view">
          {[
            { href: "/suivre", label: "Frises par Tier", on: !byStage },
            { href: "/suivre?vue=etapes", label: "Par étape", on: byStage },
          ].map((v) => (
            <Link key={v.href} href={v.href} className={`rounded-lg px-3 py-1.5 ${v.on ? "bg-brand text-on-brand" : "text-slate-600 hover:text-slate-900"}`}>
              {v.label}
            </Link>
          ))}
        </nav>

        {rows.length === 0 && (
          <p className="rounded-2xl border border-black/10 bg-white p-8 text-center text-slate-500">Aucun client en suivi pour l&apos;instant.</p>
        )}

        {cycleData ? (
          <ClientCycleBoard rows={rows} data={cycleData} canEdit={!restricted} />
        ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {FOLLOW_STATUSES.map((status) => {
            const list = rows
              .filter((r) => r.c.status === status)
              .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.due) - Number(a.due) || Number(b.stale) - Number(a.stale) || a.c.name.localeCompare(b.c.name, "fr"));
            const solid = pipelineStatusSolid[status];
            return (
              <section key={status} className="flex flex-col gap-3 rounded-2xl border border-black/10 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${solid.bg} ${solid.text}`}>{pipelineStatusLabels[status]}</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-500">{list.length}</span>
                </div>
                {list.length === 0 && <p className="px-1 text-sm text-slate-400">Aucun client à cette étape.</p>}
                {list.map(({ c, next, last, lastAt, idleDays, overdue, due, stale, trialDays, decide }) => {
                  const channelType = next ? (["CALL", "EMAIL", "LINKEDIN"] as const).find((ch) => (CHANNEL_ENTRY_TYPES[ch] as readonly string[]).includes(next.type)) : undefined;
                  return (
                    <div key={c.id} className={`flex flex-col gap-2 rounded-xl border bg-white p-3.5 shadow-sm ${overdue ? "border-red-300" : due ? "border-sky-300" : "border-black/10"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`/companies/${c.id}`} className="block truncate font-semibold text-slate-900 hover:underline">
                            {c.name}
                          </Link>
                          <p className="truncate text-xs text-slate-500">
                            {c.contacts[0] ? `${c.contacts[0].name}${c.contacts[0].role ? ` · ${c.contacts[0].role}` : ""}` : "Aucun contact"}
                          </p>
                        </div>
                        {c.assignedTo && (
                          <span title={c.assignedTo.displayName} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-900 text-[11px] font-bold text-white">
                            {c.assignedTo.displayName.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        {next ? (
                          <span className={`font-semibold ${overdue ? "text-red-600" : due ? "text-sky-700" : "text-slate-600"}`}>
                            {overdue ? "En retard · " : due ? "Aujourd'hui · " : ""}
                            {c.status === "STANDBY" ? "Réveil" : calendarEntryTypeLabels[next.type]} · {format(next.date, "EEE d MMM", { locale: fr })}
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-700">{c.status === "STANDBY" ? "Pas de date de réveil" : "Aucune action prévue"}</span>
                        )}
                        <span className={stale ? "font-semibold text-amber-700" : "text-slate-400"}>
                          {last ? `${last.content.slice(0, 40)}${last.content.length > 40 ? "…" : ""} · ` : ""}
                          {idleDays <= 0 ? "aujourd'hui" : `il y a ${formatDistanceToNowStrict(lastAt, { locale: fr })}`}
                        </span>
                      </div>
                      {next?.notes && <p className="line-clamp-2 text-xs text-slate-500">{next.notes}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {channelType && due && (
                          <Link href={`/suivre?canal=${channelType}&focus=${next!.id}`} className="rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700">
                            Traiter maintenant
                          </Link>
                        )}
                        {stale && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">À relancer</span>}
                        {trialDays !== null && (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${decide ? "bg-rose-100 text-rose-800" : "bg-cyan-50 text-cyan-800"}`}>
                            {decide ? "À trancher · " : ""}en test depuis {trialDays} jour{trialDays > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
}
