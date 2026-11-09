import Link from "next/link";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import { endOfDay, format, formatDistanceToNowStrict, isToday, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { createRelation } from "@/app/actions";
import { RelationFields } from "@/components/RelationFields";
import { LinkedinIcon, MailIcon, PhoneIcon } from "@/components/ChannelIcons";
import { cleanHref } from "@/lib/format";
import { btn, card, field, pageTitle, pill } from "@/lib/ui";
import { RELATION_CIRCLES } from "@/lib/labels";
import type { Relation } from "@/generated/prisma";

export const metadata = { title: "Relations" };

export const dynamic = "force-dynamic";

/** Relations proches : des personnes suivies pour elles-mêmes (réseau, amis, investisseurs…), hors prospection de leur entreprise. */
export default async function RelationsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await currentUser();
  const q = (await searchParams).q?.trim() ?? "";
  const contains = { contains: q, mode: "insensitive" as const };
  const relations = await prisma.relation.findMany({
    where: { ownerId: me?.uid ?? "", ...(q ? { OR: [{ name: contains }, { company: contains }, { kind: contains }, { notes: contains }] } : {}) },
    orderBy: [{ nextContactAt: { sort: "asc", nulls: "last" } }, { name: "asc" }],
  });
  const now = new Date();
  const dueCount = relations.filter((r) => r.nextContactAt && r.nextContactAt <= endOfDay(now)).length;
  // Une colonne par cercle ; « Autres » seulement s'il reste des relations sans cercle.
  const others = relations.filter((r) => !RELATION_CIRCLES.some((c) => c.id === r.circle));
  const columns = [
    ...RELATION_CIRCLES.map((c) => ({ ...c, items: relations.filter((r) => r.circle === c.id) })),
    ...(others.length ? [{ id: "autres", label: "Autres", dot: "bg-slate-400", items: others }] : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <h1 className={pageTitle}>Relations</h1>
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{relations.length}</strong> personne{relations.length > 1 ? "s" : ""}
          {dueCount > 0 && <span className="ml-4 font-semibold text-red-600">{dueCount} à recontacter</span>}
        </p>
      </header>
      <p className="text-sm text-slate-600">Ton réseau proche : une fiche par personne, suivie pour elle-même (son entreprise n&apos;est pas prospectée). Visible de toi seul.</p>

      <div className="flex flex-wrap items-start gap-3">
        <AutoFilterForm className="w-full sm:w-auto">
          <input name="q" data-page-search aria-label="Chercher une relation" defaultValue={q} placeholder="Chercher un nom, une entreprise…" className={`${field} w-full sm:w-72`} />
        </AutoFilterForm>
        <details className="ml-auto w-full sm:w-auto open:rounded-xl open:border open:border-slate-200 open:bg-white open:p-4 open:sm:min-w-[36rem]" open={relations.length === 0 && !q}>
          <summary className={`${btn("primary")} cursor-pointer list-none`}>+ Nouvelle relation</summary>
          <form action={createRelation} className="mt-4 flex flex-col gap-3">
            <RelationFields />
            <button className={`${btn("primary")} self-end`}>Créer la fiche</button>
          </form>
        </details>
      </div>

      {relations.length === 0 && q && <p className={`${card} p-8 text-center text-slate-500`}>Aucune relation ne correspond à « {q} ».</p>}

      {(relations.length > 0 || !q) && (
        <div className={`grid grid-cols-1 items-start gap-4 lg:grid-cols-3 ${columns.length > 3 ? "xl:grid-cols-4" : ""}`}>
          {columns.map((col) => (
            <section key={col.id} className="flex flex-col gap-3" aria-label={col.label}>
              <h2 className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 font-semibold text-slate-900">
                <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                {col.label} <span className="font-normal text-slate-500">· {col.items.length}</span>
              </h2>
              {col.items.length === 0 ? (
                <p className="px-1 text-sm text-slate-400">Personne pour l&apos;instant.</p>
              ) : (
                col.items.map((r) => <RelationCard key={r.id} r={r} now={now} />)
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** Carte d'une relation : prochain contact (en retard, aujourd'hui), dernier échange, coordonnées. */
function RelationCard({ r, now }: { r: Relation; now: Date }) {
  const overdue = r.nextContactAt && r.nextContactAt < startOfDay(now);
  const due = r.nextContactAt && r.nextContactAt <= endOfDay(now);
  return (
    <div className={`${card} flex flex-col gap-2 p-4 ${overdue ? "border-red-300" : due ? "border-sky-300" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/relations/${r.id}`} className="block truncate font-semibold text-slate-900 hover:underline">
            {r.name}
          </Link>
          <p className="truncate text-xs text-slate-500">{[r.role, r.company].filter(Boolean).join(" · ") || "—"}</p>
        </div>
        {r.kind && <span className={`${pill} bg-slate-100 text-slate-700`}>{r.kind}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {r.nextContactAt ? (
          <span className={`font-semibold ${overdue ? "text-red-600" : due ? "text-sky-700" : "text-slate-600"}`}>
            {overdue ? "En retard · " : due ? "Aujourd'hui · " : "Prochain contact · "}
            {format(r.nextContactAt, "EEE d MMM", { locale: fr })}
          </span>
        ) : (
          <span className="text-slate-400">Pas de date de prochain contact</span>
        )}
        <span className="text-slate-400">
          {r.lastContactAt ? `Dernier échange ${isToday(r.lastContactAt) ? "aujourd'hui" : `il y a ${formatDistanceToNowStrict(r.lastContactAt, { locale: fr })}`}` : "Aucun échange noté"}
        </span>
      </div>
      <div className="flex items-center gap-1 pt-1">
        {r.phone && (
          <a href={`tel:${r.phone.replace(/\s/g, "")}`} title={`Appeler ${r.phone}`} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <PhoneIcon className="h-4 w-4" />
          </a>
        )}
        {r.email && (
          <a href={`mailto:${r.email}`} title={`Écrire à ${r.email}`} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <MailIcon className="h-4 w-4" />
          </a>
        )}
        {r.linkedin && (
          <a href={cleanHref(r.linkedin)} target="_blank" rel="noreferrer" title="Profil LinkedIn" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <LinkedinIcon className="h-4 w-4" />
          </a>
        )}
        <Link href={`/relations/${r.id}`} className={`${btn("secondary", "sm")} ml-auto`}>
          Fiche →
        </Link>
      </div>
    </div>
  );
}
