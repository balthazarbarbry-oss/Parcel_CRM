import Link from "next/link";
import { endOfDay, format, formatDistanceToNowStrict, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, FOLLOW_STATUSES } from "@/lib/followUp";
import { CHANNEL_ENTRY_TYPES, CHANNEL_LABELS, type Channel } from "@/lib/outcomes";
import { calendarEntryTypeLabels, pipelineStatusLabels, pipelineStatusSolid } from "@/lib/labels";
import type { Prisma } from "@/generated/prisma";

const STALE_DAYS = 7;

/**
 * « Suivre » — vue d'ensemble : tous les clients de « Call de démo planifié » jusqu'au déploiement, par étape,
 * avec la prochaine action, le dernier échange, et ceux qui n'ont plus de nouvelles.
 */
export async function FollowOverview({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  const who = restricted ? "me" : sp.who === "all" ? "all" : "me";
  const mine: Prisma.CompanyWhereInput = restricted
    ? { assignedToId: user?.uid ?? "" }
    : who === "all"
      ? {}
      : { OR: [{ assignedToId: user?.uid ?? "" }, { assignedToId: null }] };
  const now = new Date();
  const today = startOfDay(now);

  const [companies, counts] = await Promise.all([
    prisma.company.findMany({
      where: { AND: [{ status: { in: FOLLOW_STATUSES } }, IN_PIPELINE, mine] },
      take: 300,
      include: {
        contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 },
        assignedTo: { select: { displayName: true } },
        calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1 },
        interactions: { orderBy: { date: "desc" }, take: 1 },
      },
    }),
    Promise.all(
      (["CALL", "EMAIL", "LINKEDIN"] as const).map((c) =>
        prisma.calendarEntry.count({
          where: {
            status: "PLANNED",
            date: { lte: endOfDay(now) },
            type: { in: [...CHANNEL_ENTRY_TYPES[c]] },
            AND: [ENTRY_FOLLOW, restricted ? { ownerId: user?.uid ?? "" } : who === "all" ? {} : { OR: [{ ownerId: user?.uid ?? "" }, { ownerId: null }] }],
          },
        })
      )
    ),
  ]);
  const channelCounts: Record<Channel, number> = { CALL: counts[0], EMAIL: counts[1], LINKEDIN: counts[2] };
  const whoHref = (w: "me" | "all") => `/suivre?vue=tous${w === "all" ? "&who=all" : ""}`;

  const rows = companies.map((c) => {
    const next = c.calendarEntries[0] ?? null;
    const last = c.interactions[0] ?? null;
    const lastAt = last?.date ?? c.updatedAt;
    const idleDays = Math.floor((now.getTime() - lastAt.getTime()) / 86400000);
    const overdue = next ? next.date < today : false;
    const due = next ? next.date <= endOfDay(now) : false;
    // Sans tâche prévue et sans échange depuis une semaine : le client risque d'être oublié.
    const stale = !next && idleDays >= STALE_DAYS;
    return { c, next, last, lastAt, idleDays, overdue, due, stale };
  });

  return (
    <div className="mx-[calc(50%-50vw)] px-4 sm:px-6">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-5">
        <header className="flex flex-wrap items-center gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">Suivre</h1>
          <nav className="flex items-center gap-1 rounded-lg border border-black/10 bg-white p-1">
            {(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => (
              <Link key={c} href={`/suivre?canal=${c}${who === "all" ? "&who=all" : ""}`} className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
                {CHANNEL_LABELS[c]} <span className="text-slate-400">{channelCounts[c]}</span>
              </Link>
            ))}
            <span className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white">Tous les clients {rows.length}</span>
          </nav>
          {!restricted && (
            <nav className="flex items-center gap-1 rounded-lg border border-black/10 bg-white p-1 text-sm">
              {(["me", "all"] as const).map((w) => (
                <Link key={w} href={whoHref(w)} className={`rounded-md px-3 py-1.5 font-medium ${w === who ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                  {w === "me" ? "Mes clients" : "Toute l'équipe"}
                </Link>
              ))}
            </nav>
          )}
        </header>

        <p className="text-sm text-slate-600">
          Les clients en <strong>Call de démo planifié</strong> et après quittent « Prospecter » : leurs relances, appels et mails se traitent ici.
        </p>

        {rows.length === 0 && (
          <p className="rounded-2xl border border-black/10 bg-white p-8 text-center text-slate-500">Aucun client en suivi pour l&apos;instant.</p>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {FOLLOW_STATUSES.map((status) => {
            const list = rows
              .filter((r) => r.c.status === status)
              .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.due) - Number(a.due) || Number(b.stale) - Number(a.stale) || a.c.name.localeCompare(b.c.name, "fr"));
            const solid = pipelineStatusSolid[status];
            return (
              <section key={status} className="flex flex-col gap-3 rounded-2xl border border-black/10 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-3.5 py-1.5 text-sm font-bold shadow-sm ${solid.bg} ${solid.text}`}>{pipelineStatusLabels[status]}</span>
                  <span className="text-sm font-semibold tabular-nums text-slate-500">{list.length}</span>
                </div>
                {list.length === 0 && <p className="px-1 text-sm text-slate-400">Aucun client à cette étape.</p>}
                {list.map(({ c, next, last, lastAt, idleDays, overdue, due, stale }) => {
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
                            {calendarEntryTypeLabels[next.type]} · {format(next.date, "EEE d MMM", { locale: fr })}
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-700">Aucune action prévue</span>
                        )}
                        <span className={stale ? "font-semibold text-amber-700" : "text-slate-400"}>
                          {last ? `${last.content.slice(0, 40)}${last.content.length > 40 ? "…" : ""} · ` : ""}
                          {idleDays <= 0 ? "aujourd'hui" : `il y a ${formatDistanceToNowStrict(lastAt, { locale: fr })}`}
                        </span>
                      </div>
                      {next?.notes && <p className="line-clamp-2 text-xs text-slate-500">{next.notes}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Link href={`/companies/${c.id}`} className="rounded-md border border-black/15 px-2.5 py-1 text-xs font-medium hover:bg-slate-50">
                          Fiche →
                        </Link>
                        {channelType && due && (
                          <Link href={`/suivre?canal=${channelType}&who=all&focus=${next!.id}`} className="rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700">
                            Traiter maintenant
                          </Link>
                        )}
                        {stale && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">À relancer</span>}
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
