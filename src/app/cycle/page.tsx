import Link from "next/link";
import { redirect } from "next/navigation";
import { format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { byCycleOrder, categoryCounts, loadCycleRows } from "@/lib/cycleData";
import { refreshTiers } from "@/lib/tier";
import { CYCLE, MEETING_LABEL } from "@/lib/salesCycle";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { categoryOf } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import { SpaceNav } from "@/components/SpaceNav";

export const dynamic = "force-dynamic";

const PER_COLUMN = 60;
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-sm font-medium ${on ? "border-blue-950 bg-blue-950 text-white" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`;

type Card = { id: string; name: string; category: string; when: string; late: boolean; contact: string | null };

/** Cycle de vente : une colonne par étape (Cold call → … → Meeting booké), les entreprises prospectées dedans ; tous les secteurs ou un seul. */
export default async function CyclePage({ searchParams }: { searchParams: Promise<{ secteur?: string; who?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/login");
  const restricted = user.role === "RESTRICTED";
  const scope = !restricted && sp.who === "all" ? "all" : "mine";
  await refreshTiers();
  const [rows, meetings, extras] = await Promise.all([
    loadCycleRows({ userId: user.uid, scope }),
    prisma.company.findMany({
      where: { AND: [IN_PIPELINE, { status: "DEMO_SCHEDULED" }, ...(scope === "mine" ? [{ OR: [{ assignedToId: user.uid }, { assignedToId: null }] }] : [])] },
      select: {
        id: true, name: true, website: true, tags: true, sector: true, shopCategory: true,
        calendarEntries: { where: { type: "DEMO", status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true } },
      },
    }),
    getSectorExtras(),
  ]);
  const names = sectorNames(extras);
  const active = rows.filter((r) => !r.snoozedUntil && r.stage && r.tier !== "C");
  const paused = rows.filter((r) => r.snoozedUntil);
  const meetingCards: Card[] = meetings.map((m) => ({
    id: m.id,
    name: m.name,
    category: categoryOf({ name: m.name, website: m.website, tags: m.tags, sector: m.sector, shopCategory: m.shopCategory }, names).category,
    when: m.calendarEntries[0] ? `Démo le ${format(m.calendarEntries[0].date, "EEE d MMM", { locale: fr })}` : "Démo à fixer",
    late: false,
    contact: null,
  }));
  const sectors = categoryCounts([...active, ...meetingCards]);
  const secteur = sectors.some((s) => s.category === sp.secteur) ? sp.secteur! : null;
  const inSector = <T extends { category: string }>(x: T) => !secteur || x.category === secteur;
  const todayStart = startOfDay(new Date()).getTime();
  const columns = [
    ...CYCLE.map((s) => ({
      key: s.key,
      label: s.label,
      tone: s.channel === "CALL" ? "border-violet-300 bg-violet-50 text-violet-950" : s.channel === "LINKEDIN" ? "border-sky-300 bg-sky-50 text-sky-950" : "border-red-200 bg-red-50 text-red-900",
      cards: active
        .filter((r) => r.stage === s.key && inSector(r))
        .sort(byCycleOrder)
        .map(
          (r): Card => ({
            id: r.id,
            name: r.name,
            category: r.category,
            when: !r.task ? "À démarrer" : `${r.task.date.getTime() < todayStart ? "En retard · " : ""}${format(r.task.date, "EEE d MMM", { locale: fr })}`,
            late: !!r.task && r.task.date.getTime() < todayStart,
            contact: r.contact?.name ?? null,
          })
        ),
    })),
    { key: "MEETING", label: MEETING_LABEL, tone: "border-emerald-300 bg-emerald-50 text-emerald-950", cards: meetingCards.filter(inSector) },
  ];
  const href = (p: { secteur?: string | null; who?: string }) => {
    const q = new URLSearchParams();
    const s = p.secteur === undefined ? secteur : p.secteur;
    if (s) q.set("secteur", s);
    if ((p.who ?? scope) === "all") q.set("who", "all");
    return `/cycle${q.size ? `?${q}` : ""}`;
  };

  return (
    <div className="mx-[calc(50%-50vw)] flex flex-col gap-4 px-4 sm:px-6">
      <SpaceNav space="pilotage" admin={!restricted} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cycle de vente</h1>
          <p className="text-sm text-slate-500">
            Chaque entreprise prospectée dans son étape. Une entreprise est dans la colonne de sa prochaine étape (les trois canaux avancent en parallèle).{" "}
            {paused.filter(inSector).length > 0 && `${paused.filter(inSector).length} en pause (fin du schéma sans réponse), cachée(s) 3 semaines.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!restricted && (
            <nav className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm">
              {(["mine", "all"] as const).map((w) => (
                <Link key={w} href={href({ who: w })} className={`rounded-md px-3 py-1.5 font-medium ${w === scope ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                  {w === "mine" ? "Mes entreprises" : "Toute l'équipe"}
                </Link>
              ))}
            </nav>
          )}
          <Link href="/listes" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            ← Listes
          </Link>
        </div>
      </header>

      <nav aria-label="Secteurs" className="flex flex-wrap items-center gap-1.5" data-testid="cycle-sectors">
        <Link href={href({ secteur: null })} className={chip(!secteur)}>Tous les secteurs</Link>
        {sectors.map((s) => (
          <Link key={s.category} href={href({ secteur: s.category })} className={chip(secteur === s.category)}>
            {s.category} <span className="opacity-60">{s.n}</span>
          </Link>
        ))}
      </nav>

      <div className="overflow-x-auto pb-2">
        <ol className="grid min-w-[1100px] grid-cols-6 gap-3" data-testid="cycle-board">
          {columns.map((col) => (
            <li key={col.key} className="flex min-w-0 flex-col gap-2" data-column={col.key}>
              <div className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm font-bold ${col.tone}`}>
                {col.label} <span className="font-semibold opacity-70">{col.cards.length}</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {col.cards.slice(0, PER_COLUMN).map((c) => (
                  <li key={c.id}>
                    <Link href={`/companies/${c.id}`} className="flex flex-col gap-0.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm hover:border-blue-300 hover:shadow-sm">
                      <span className="truncate font-semibold text-slate-900">{c.name}</span>
                      <span className={`text-xs ${c.late ? "font-semibold text-amber-700" : "text-slate-500"}`}>{c.when}</span>
                      {(c.contact || !secteur) && (
                        <span className="truncate text-xs text-slate-500">
                          {[c.contact, secteur ? null : c.category].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
                {col.cards.length > PER_COLUMN && <li className="px-1 text-xs text-slate-500">+ {col.cards.length - PER_COLUMN} autres</li>}
                {!col.cards.length && <li className="px-1 text-xs text-slate-400">Aucune entreprise</li>}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
