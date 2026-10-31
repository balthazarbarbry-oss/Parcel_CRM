import Link from "next/link";
import { redirect } from "next/navigation";
import { endOfDay, startOfDay, subDays } from "date-fns";
import { currentUser } from "@/lib/currentUser";
import { prisma } from "@/lib/prisma";
import { activityFeed, FEED_CATEGORIES, teamSummary, type FeedCategory } from "@/lib/activityFeed";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { AutoFilterForm } from "@/components/AutoFilterForm";

export const metadata = { title: "Historique" };

export const dynamic = "force-dynamic";

type SP = { who?: string; cat?: string | string[]; period?: string; from?: string; to?: string; q?: string; company?: string; auto?: string; before?: string };

/** Par défaut : pas de tâches (posées et déplacées par le cycle tout seul). Elles restent à cocher pour qui veut les voir. */
const DEFAULT_CATS: FeedCategory[] = ["exchange", "note", "status", "record"];

const PERIODS = [
  { key: "today", label: "Aujourd'hui" },
  { key: "yesterday", label: "Hier" },
  { key: "7", label: "7 derniers jours" },
  { key: "30", label: "30 derniers jours" },
  { key: "all", label: "Depuis le début" },
  { key: "custom", label: "Dates choisies" },
] as const;

function range(sp: SP): { from: Date | null; to: Date | null } {
  const now = new Date();
  switch (sp.period ?? "7") {
    case "today":
      return { from: startOfDay(now), to: null };
    case "yesterday":
      return { from: startOfDay(subDays(now, 1)), to: endOfDay(subDays(now, 1)) };
    case "30":
      return { from: startOfDay(subDays(now, 29)), to: null };
    case "all":
      return { from: null, to: null };
    case "custom":
      return {
        from: /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? startOfDay(new Date(`${sp.from}T12:00`)) : null,
        to: /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? endOfDay(new Date(`${sp.to}T12:00`)) : null,
      };
    default:
      return { from: startOfDay(subDays(now, 6)), to: null };
  }
}

/**
 * Historique de toute l'équipe : chaque échange, note, changement de statut et modification de fiche ou de contact, avec qui l'a fait et le détail
 * avant → après. Les filtres (personne, type, période, entreprise) s'appliquent dès qu'ils changent. Seuls les échanges et les modifications de fiche
 * sont comptés. Ce que le CRM fait tout seul reste caché, sauf à cocher « Actions automatiques ». Un profil restreint ne voit que ce qu'il a fait lui-même.
 */
export default async function HistoriquePage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await currentUser();
  if (!me) redirect("/login");
  const sp = await searchParams;
  const restricted = me.role === "RESTRICTED";
  const users = await prisma.user.findMany({ select: { id: true, displayName: true }, orderBy: { createdAt: "asc" } });
  const who = restricted ? me.uid : users.some((u) => u.id === sp.who) ? sp.who! : null;
  const picked = (Array.isArray(sp.cat) ? sp.cat : sp.cat ? [sp.cat] : []).filter((c): c is FeedCategory => FEED_CATEGORIES.some((k) => k.key === c));
  const cats = picked.length ? picked : DEFAULT_CATS;
  const { from, to } = range(sp);
  const auto = sp.auto === "1";
  const company = sp.company ? await prisma.company.findUnique({ where: { id: sp.company }, select: { id: true, name: true } }) : null;
  const before = sp.before && !Number.isNaN(new Date(sp.before).getTime()) ? new Date(sp.before) : null;

  const [{ items, next }, summary] = await Promise.all([
    activityFeed({ userId: who, companyId: company?.id ?? null, q: company ? null : sp.q, categories: cats, from, to, auto, before, limit: 80 }),
    restricted ? null : teamSummary(from ?? new Date(0), to ?? new Date()),
  ]);

  const params = (over: Partial<Record<keyof SP, string | string[] | null>>) => {
    const p = new URLSearchParams();
    const merged: Partial<Record<keyof SP, string | string[] | null | undefined>> = { who: who ?? undefined, cat: picked, period: sp.period, from: sp.from, to: sp.to, q: sp.q, company: sp.company, auto: sp.auto, ...over };
    for (const [k, v] of Object.entries(merged)) {
      if (v === null || v === undefined || v === "") continue;
      for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
    }
    const s = p.toString();
    return `/historique${s ? `?${s}` : ""}`;
  };
  const period = sp.period ?? "7";
  const input = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Historique</h1>
          <p className="text-sm text-slate-600">{restricted ? "Tes échanges et tes modifications de fiche." : "Les échanges et les modifications de fiche de toute l'équipe."}</p>
        </div>
        {company && (
          <p className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-900">
            Fiche : <Link href={`/companies/${company.id}`} className="font-semibold hover:underline">{company.name}</Link>{" "}
            <Link href={params({ company: null, before: null })} className="ml-1 text-blue-700 hover:underline" aria-label="Retirer le filtre entreprise">✕</Link>
          </p>
        )}
      </header>

      {/* Remonté quand les filtres changent ailleurs (clic sur une personne) : le menu déroulant suit. */}
      <AutoFilterForm key={[who, period, ...cats, auto].join("|")} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        {company && <input type="hidden" name="company" value={company.id} />}
        <div className="flex flex-wrap items-end gap-3">
          {!restricted && (
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Qui
              <select name="who" defaultValue={who ?? ""} className={input}>
                <option value="">Toute l&apos;équipe</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Période
            <select name="period" defaultValue={period} className={input}>
              {PERIODS.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
          </label>
          {period === "custom" && (
            <>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                Du
                <input type="date" name="from" defaultValue={sp.from} className={input} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                Au
                <input type="date" name="to" defaultValue={sp.to} className={input} />
              </label>
            </>
          )}
          {!company && (
            <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-slate-600">
              Entreprise
              <input name="q" defaultValue={sp.q} placeholder="Nom de l'entreprise…" className={`${input} min-w-[180px]`} />
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {FEED_CATEGORIES.map((c) => (
            <label key={c.key} className="flex items-center gap-1.5">
              <input type="checkbox" name="cat" value={c.key} defaultChecked={cats.includes(c.key)} /> {c.label}
            </label>
          ))}
          <label className="flex items-center gap-1.5 text-slate-600">
            <input type="checkbox" name="auto" value="1" defaultChecked={auto} /> Actions automatiques du CRM
          </label>
        </div>
      </AutoFilterForm>

      {summary && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {summary.map((u) => (
            <Link
              key={u.id}
              data-user={u.id}
              data-total={u.total}
              href={params({ who: who === u.id ? null : u.id, before: null })}
              className={`rounded-lg border bg-white p-3 text-sm hover:border-blue-300 ${who === u.id ? "border-blue-500 ring-1 ring-blue-500" : "border-black/10"}`}
              title={who === u.id ? "Revoir toute l'équipe" : `Voir seulement ${u.name}`}
            >
              <p className="font-semibold">{u.name}</p>
              <p className="text-2xl font-bold tabular-nums">{u.total}</p>
              <p className="flex flex-wrap gap-x-2 text-xs font-semibold">
                <span className="text-red-700">{u.mails} mail{u.mails > 1 ? "s" : ""}</span>
                <span className="text-blue-700">{u.linkedin} LinkedIn</span>
                <span className="text-violet-700">{u.calls} appel{u.calls > 1 ? "s" : ""}</span>
                {u.whatsapp > 0 && <span className="text-green-700">{u.whatsapp} WhatsApp</span>}
                {u.meetings > 0 && <span className="text-teal-700">{u.meetings} RDV</span>}
                <span className="text-orange-700">{u.changes} fiche{u.changes > 1 ? "s" : ""}</span>
              </p>
            </Link>
          ))}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <HistoryTimeline items={items} showCompany={!company} personHref={restricted ? undefined : (id) => params({ who: id, before: null })} />
        {next && (
          <div className="mt-5 flex justify-center">
            <Link href={params({ before: next })} className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium hover:bg-slate-50">
              Voir plus ancien →
            </Link>
          </div>
        )}
        {before && (
          <p className="mt-3 text-center text-xs">
            <Link href={params({ before: null })} className="text-blue-800 hover:underline">↑ Revenir au plus récent</Link>
          </p>
        )}
      </section>
    </div>
  );
}
