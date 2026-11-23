import Link from "next/link";
import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { isHoliday, isOffDay, workday } from "@/lib/dates";
import { backFrom, leaveOn } from "@/lib/leaves";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { REPLY_NOTE_PREFIX, isFixedTime } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";
import { LinkedText } from "@/components/LinkedText";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";
import { isFollowStatus } from "@/lib/followUp";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { myDayProgress, type ChannelProgress as ChannelProgressData } from "@/lib/prospectQueue";

/** Jour off (week-end, jour férié, congé, journée non travaillée chaque semaine) : ni prospection ni tâches ce jour-là. */
export function OffDayNotice({ day, leave }: { day: Date; leave?: { end: string; weekly: boolean } | null }) {
  const until = leave && !leave.weekly ? leave.end : undefined;
  const back = until ? backFrom(until) : leave ? workday(addDays(day, 1)) : workday(day);
  const [title, why] = until
    ? ["Tu es en congé", `Pas de prospection jusqu'au ${format(new Date(`${until}T12:00`), "d MMMM", { locale: fr })} inclus : tes tâches t'attendent à ton retour.`]
    : leave
      ? ["Jour non travaillé", "Tu ne travailles pas ce jour-là chaque semaine : pas de prospection, tes tâches passent au jour suivant."]
      : isHoliday(day)
        ? ["C'est un jour férié", "Pas de prospection les jours fériés : aucune tâche aujourd'hui."]
        : ["C'est le week-end", "Pas de prospection le samedi et le dimanche : aucune tâche ces jours-là."];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-2">
      <h2 className="font-semibold text-lg">{title}</h2>
      <p className="text-sm text-slate-600">{why} Tout reprend {format(back, "EEEE d MMMM", { locale: fr })}.</p>
      <Link href={`/today?date=${format(back, "yyyy-MM-dd")}`} className="self-start text-sm font-semibold text-blue-800 hover:underline">
        Voir ce jour-là →
      </Link>
    </section>
  );
}

/** Canaux d'acquisition de la barre d'avancement du jour : libellé, icône à la couleur du canal (charte). */
const CHANNELS = [
  { key: "EMAIL", label: "Mails", done: "envoyés", Icon: MailIcon, tone: "text-red-600" },
  { key: "CALL", label: "Appels", done: "passés", Icon: PhoneIcon, tone: "text-violet-600" },
  { key: "LINKEDIN", label: "LinkedIn", done: "envoyés", Icon: LinkedinIcon, tone: "text-sky-600" },
  { key: "WHATSAPP", label: "WhatsApp", done: "envoyés", Icon: WhatsappIcon, tone: "text-emerald-600" },
] as const;

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Avancement d'un canal : X envois enregistrés aujourd'hui sur Y = X + ce qui reste dans la file de Prospecter.
 * File vide : « X / X — Terminé » ; rien d'envoyé ni à faire : « Aucune action à traiter ». LinkedIn : invitations et messages détaillés.
 */
function ChannelProgress({ c, p }: { c: (typeof CHANNELS)[number]; p: ChannelProgressData }) {
  const total = p.done + p.todo;
  const ratio = total ? p.done / total : 0;
  const bar = !total ? "bg-slate-200" : ratio >= 1 ? "bg-emerald-500" : ratio >= 0.6 ? "bg-blue-600" : ratio > 0 ? "bg-amber-500" : "bg-red-400";
  const detail = c.key === "LINKEDIN" && p.done ? `${plural(p.invites ?? 0, "invitation")} · ${plural(p.messages ?? 0, "message")}` : null;
  return (
    <div className="flex flex-col gap-1.5" data-testid={`now-progress-${c.key}`} title={total ? `${p.done} ${c.done} aujourd'hui, ${p.todo} encore dans la file` : "Aucune action à traiter"}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-slate-800">
          <c.Icon className={`h-4 w-4 ${c.tone}`} />
          {c.label}
          {detail && <span className="font-normal text-slate-500">· {detail}</span>}
        </span>
        <span className="tabular-nums text-slate-600" data-testid={`now-progress-${c.key}-text`}>
          {!total ? (
            "Aucune action à traiter"
          ) : p.todo === 0 ? (
            <>
              <strong className="text-slate-900">{p.done}</strong> / {p.done} — <span className="font-semibold text-emerald-700">Terminé</span>
            </>
          ) : (
            <>
              <strong className="text-slate-900">{p.done}</strong> / {total} {c.done}
            </>
          )}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`${c.label} : ${p.done} sur ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={p.done}>
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
    </div>
  );
}

/** « Quoi faire maintenant » : avancement du jour par canal, démos, rappels promis et réponses de prospects à traiter (la prospection due se lance depuis « Prospecter »). */
export async function NowPanel({ userId, restricted = false }: { userId: string; restricted?: boolean }) {
  const now = new Date();
  const leave = await leaveOn(userId, now);
  if (isOffDay(now) || leave) return <OffDayNotice day={now} leave={leave} />;
  const start = startOfDay(now);
  const end = endOfDay(now);
  // Un profil restreint ne voit que ses propres tâches (pas celles sans responsable).
  // Les entreprises de pertinence « Peu » sont hors pipeline : rien à faire pour elles.
  const mine: Prisma.CalendarEntryWhereInput = {
    AND: [ENTRY_IN_PIPELINE],
    // Tâches dont on est responsable, ou sur lesquelles on a été ajouté (« Avec aussi »).
    ...(restricted
      ? { OR: [{ ownerId: userId }, { participants: { some: { id: userId } } }] }
      : { OR: [{ ownerId: userId }, { ownerId: null }, { participants: { some: { id: userId } } }] }),
  };

  const scoped = (scope: Prisma.CalendarEntryWhereInput): Prisma.CalendarEntryWhereInput => ({ ...mine, AND: [ENTRY_IN_PIPELINE, scope] });
  const [progress, demosAll, repliesAll, timedAll] = await Promise.all([
    // Avancement du jour : envois enregistrés aujourd'hui, et ce qui reste dans ma file de Prospecter (même sélection que la file).
    myDayProgress(userId, restricted, now),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "DEMO", date: { gte: start, lte: end }, ...mine },
      orderBy: { date: "asc" },
      include: { company: { select: { id: true, name: true } }, contact: { select: { name: true } } },
    }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, ...mine },
      orderBy: { date: "asc" },
      take: 8,
      include: { company: { select: { id: true, name: true, status: true } }, contact: { select: { name: true } } },
    }),
    // Rappels promis à heure fixe aujourd'hui (repérés ensuite d'après leur marque).
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] }, date: { gte: start, lte: end }, ...scoped({}) },
      orderBy: { date: "asc" },
      take: 200,
      include: { company: { select: { id: true, name: true, status: true } }, contact: { select: { name: true } } },
    }),
  ]);
  const promised = timedAll.filter((e) => e.company && isFixedTime(e)).slice(0, 8);

  // Démos et réponses de prospects sont toujours liées à une entreprise.
  const hasCompany = <T extends { company: { id: string; name: string } | null }>(e: T): e is T & { company: { id: string; name: string } } => e.company !== null;
  const demos = demosAll.filter(hasCompany);
  const replies = repliesAll.filter(hasCompany);

  const nothing = demos.length === 0 && promised.length === 0 && replies.length === 0;
  const day = format(now, "EEEE d MMMM", { locale: fr });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="font-semibold text-lg">À faire maintenant</h2>
        <span className="text-sm text-slate-500 capitalize">{day}</span>
      </div>

      <div className="flex flex-col gap-3 rounded-lg bg-white px-4 py-3 ring-1 ring-inset ring-slate-200" data-testid="now-progress">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Avancement du jour</h3>
          <Link href="/charge" className="text-sm font-semibold text-blue-800 hover:underline">
            Charge →
          </Link>
        </div>
        <div className="flex flex-col gap-3">
          {CHANNELS.map((c) => (
            <ChannelProgress key={c.key} c={c} p={progress[c.key]} />
          ))}
        </div>
      </div>

      {demos.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Démos du jour</h3>
          <ul className="flex flex-col gap-2">
            {demos.map((d) => (
              <li key={d.id} className="rounded-lg border border-blue-200 bg-white px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-mono text-sm font-bold text-slate-900">{format(d.date, "HH:mm")}</span>
                  <Link href={`/companies/${d.company.id}`} className="font-semibold hover:underline">
                    {d.company.name}
                  </Link>
                  {d.contact && <span className="text-sm text-slate-500">— {d.contact.name}</span>}
                  {d.notes && <LinkedText text={d.notes} className="text-sm text-slate-600" />}
                </div>
                <span className="flex items-center gap-2">
                  <Link href={`/companies/${d.company.id}`} className="rounded-md border border-black/15 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
                    Préparer la démo
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {promised.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-blue-900">Rappels promis ({promised.length})</h3>
          <ul className="flex flex-col gap-2">
            {promised.map((p) => {
              const soon = p.date.getTime() - now.getTime() <= 15 * 60_000;
              return (
                <li key={p.id} className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap ${soon ? "border-amber-300 bg-amber-50" : "border-blue-200 bg-white"}`}>
                  <div className="flex items-center gap-3 flex-wrap min-w-0">
                    <span className="font-mono text-sm font-bold text-slate-900">{format(p.date, "HH:mm")}</span>
                    <Link href={`/companies/${p.company!.id}`} className="font-semibold hover:underline">
                      {p.company!.name}
                    </Link>
                    {p.contact && <span className="text-sm text-slate-500">— {p.contact.name}</span>}
                    {p.notes && <span className="text-sm text-slate-600 truncate">{p.notes}</span>}
                  </div>
                  <Link href={treatHref(p) ?? `/companies/${p.company!.id}`} className="rounded-md bg-brand text-on-brand px-3 py-1.5 text-sm font-semibold hover:bg-brand-strong">
                    {soon ? "C'est l'heure →" : "Traiter →"}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {replies.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-700">Réponses à traiter ({replies.length})</h3>
          <ul className="flex flex-col gap-2">
            {replies.map((r) => (
              <li key={r.id} className="rounded-lg border border-emerald-300 bg-white px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap min-w-0">
                  <Link href={`/companies/${r.company.id}`} className="font-semibold hover:underline">
                    {r.company.name}
                  </Link>
                  <span className="text-sm text-slate-600 truncate">{(r.notes ?? "").replace(REPLY_NOTE_PREFIX, "").replace(/^ de /, "")}</span>
                </div>
                <Link
                  href={`${isFollowStatus(r.company.status) ? "/suivre" : "/prospecter"}?canal=EMAIL&focus=${r.id}`}
                  className="rounded-md bg-emerald-600 text-white px-3 py-1.5 text-sm font-semibold hover:bg-emerald-700"
                >
                  Répondre →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {nothing && <p className="text-sm text-slate-600">Rien d&apos;urgent : ni démo, ni rappel promis, ni réponse à traiter.</p>}
    </section>
  );
}
