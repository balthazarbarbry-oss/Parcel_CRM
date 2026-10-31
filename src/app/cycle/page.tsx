import Link from "next/link";
import { redirect } from "next/navigation";
import { format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { byCycleOrder, categoryCounts, loadCycleRows } from "@/lib/cycleData";
import { refreshTiers } from "@/lib/tier";
import { CYCLE, MAIL_STEPS, MAIL_STEP_LABELS, MEETING_LABEL, stageOfEntry } from "@/lib/salesCycle";
import { conversationStages } from "@/lib/cycleEngine";
import { TierPill } from "@/components/TierPill";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { categoryOf } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import { SpaceNav } from "@/components/SpaceNav";

export const metadata = { title: "Cycle de vente" };

export const dynamic = "force-dynamic";

const PER_COLUMN = 60;
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-sm font-medium ${on ? "border-brand bg-brand text-on-brand" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`;

type Card = { id: string; name: string; tier: string | null; category: string; when: string; late: boolean; contact: string | null };

/** Cycle de vente : une colonne par étape (Cold call → … → Meeting booké), les entreprises prospectées dedans ; tous les secteurs ou un seul. */
export default async function CyclePage({ searchParams }: { searchParams: Promise<{ secteur?: string; who?: string; vue?: string }> }) {
  const sp = await searchParams;
  // « Cycle des mails » : une colonne par mail (Mail 1, Relance 1, 2, 3), d'après ce que chaque contact a déjà reçu.
  const vue = sp.vue === "mails" ? "mails" : "tout";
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
        id: true, name: true, tier: true, website: true, tags: true, sector: true, shopCategory: true,
        calendarEntries: { where: { type: "DEMO", status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true } },
      },
    }),
    getSectorExtras(),
  ]);
  const names = sectorNames(extras);
  const active = rows.filter((r) => !r.snoozedUntil && r.stage);
  const paused = rows.filter((r) => r.snoozedUntil);
  const meetingCards: Card[] = meetings.map((m) => ({
    id: m.id,
    name: m.name,
    tier: m.tier,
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
        tone:
        s.channel === "CALL"
          ? "border-violet-300 bg-violet-50 text-violet-950"
          : s.channel === "LINKEDIN"
            ? "border-sky-300 bg-sky-50 text-sky-950"
            : s.channel === "WHATSAPP"
              ? "border-green-300 bg-green-50 text-green-950"
              : "border-red-200 bg-red-50 text-red-900",
      cards: active
        .filter((r) => r.stage === s.key && inSector(r))
        .sort(byCycleOrder)
        .map(
          (r): Card => ({
            id: r.id,
            name: r.name,
            category: r.category,
            tier: r.tier,
            when: !r.task ? "À démarrer" : `${r.task.date.getTime() < todayStart ? "En retard · " : ""}${format(r.task.date, "EEE d MMM", { locale: fr })}`,
            late: !!r.task && r.task.date.getTime() < todayStart,
            contact: r.contact?.name ?? null,
          })
        ),
    })),
    { key: "MEETING", label: MEETING_LABEL, tone: "border-emerald-300 bg-emerald-50 text-emerald-950", cards: meetingCards.filter(inSector) },
  ];

  // Cycle des mails : le prochain mail prévu de chaque entreprise, rangé selon ce que son contact a déjà reçu (Mail 1 tant que rien n'est parti).
  const mailColumns: typeof columns = [];
  if (vue === "mails") {
    const shown = active.filter(inSector);
    const byId = new Map(shown.map((r) => [r.id, r]));
    const [tasks, lastSent] = await Promise.all([
      prisma.calendarEntry.findMany({
        where: { companyId: { in: [...byId.keys()] }, status: "PLANNED", type: { in: ["EMAIL", "FOLLOW_UP"] }, OR: [{ cycleStage: { in: MAIL_STEPS } }, { cycleStage: null, notes: null }] },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        select: { id: true, date: true, companyId: true, contactId: true, cycleStage: true, followUpNumber: true, notes: true, type: true, contact: { select: { name: true } } },
      }),
      prisma.interaction.groupBy({ by: ["companyId"], where: { companyId: { in: [...byId.keys()] }, type: "EMAIL", content: { startsWith: "Mail envoyé" } }, _max: { date: true } }),
    ]);
    const next = new Map<string, (typeof tasks)[number]>();
    for (const t of tasks) if (t.companyId && !next.has(t.companyId)) next.set(t.companyId, t);
    const step = await conversationStages([...next.values()].map((t) => ({ id: t.id, companyId: t.companyId!, contactId: t.contactId, stage: stageOfEntry(t) })));
    const sentAt = new Map(lastSent.map((l) => [l.companyId, l._max.date]));
    for (const key of MAIL_STEPS) {
      const cards = [...next.values()]
        .filter((t) => (step.get(t.id) ?? stageOfEntry(t)) === key)
        .sort((a, b) => a.date.getTime() - b.date.getTime())
        .map((t): Card => {
          const r = byId.get(t.companyId!)!;
          const late = t.date.getTime() < todayStart;
          const last = sentAt.get(t.companyId!);
          return {
            id: r.id,
            name: r.name,
            tier: r.tier,
            category: r.category,
            when: `${late ? "En retard · " : ""}${format(t.date, "EEE d MMM", { locale: fr })}${last ? ` · dernier mail le ${format(last, "d MMM", { locale: fr })}` : ""}`,
            late,
            contact: t.contact?.name ?? null,
          };
        });
      mailColumns.push({ key, label: MAIL_STEP_LABELS[key], tone: "border-red-200 bg-red-50 text-red-900", cards });
    }
  }
  const board = vue === "mails" ? mailColumns : columns;
  const href = (p: { secteur?: string | null; who?: string; vue?: string }) => {
    const q = new URLSearchParams();
    const s = p.secteur === undefined ? secteur : p.secteur;
    if (s) q.set("secteur", s);
    if ((p.who ?? scope) === "all") q.set("who", "all");
    if ((p.vue ?? vue) === "mails") q.set("vue", "mails");
    return `/cycle${q.size ? `?${q}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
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
        </div>
      </header>

      <nav aria-label="Vue" className="flex flex-wrap items-center gap-1.5" data-testid="cycle-views">
        <Link href={href({ vue: "tout" })} className={chip(vue === "tout")}>Tout le cycle</Link>
        <Link href={href({ vue: "mails" })} className={chip(vue === "mails")}>Cycle des mails</Link>
        {vue === "mails" && (
          <Link href="/prospecter?canal=EMAIL" className="ml-1 text-sm font-semibold text-blue-800 hover:underline">
            Envoyer par étape dans Prospecter → Mails
          </Link>
        )}
      </nav>

      <nav aria-label="Secteurs" className="flex flex-wrap items-center gap-1.5" data-testid="cycle-sectors">
        <Link href={href({ secteur: null })} className={chip(!secteur)}>Tous les secteurs</Link>
        {sectors.map((s) => (
          <Link key={s.category} href={href({ secteur: s.category })} className={chip(secteur === s.category)}>
            {s.category} <span className="opacity-60">{s.n}</span>
          </Link>
        ))}
      </nav>

      <div className="overflow-x-auto pb-2">
        <ol className={`grid gap-3 ${vue === "mails" ? "min-w-[760px] grid-cols-4" : "min-w-[1100px] grid-cols-6"}`} data-testid="cycle-board" data-view={vue}>
          {board.map((col) => (
            <li key={col.key} className="flex min-w-0 flex-col gap-2" data-column={col.key}>
              <div className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm font-bold ${col.tone}`}>
                {col.label} <span className="font-semibold opacity-70">{col.cards.length}</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {col.cards.slice(0, PER_COLUMN).map((c) => (
                  <li key={c.id}>
                    <Link href={`/companies/${c.id}`} className="flex flex-col gap-0.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm hover:border-blue-300 hover:shadow-sm">
                      <span className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-semibold text-slate-900">{c.name}</span>
                        <TierPill tier={c.tier} />
                      </span>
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
