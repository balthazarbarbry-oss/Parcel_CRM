import Link from "next/link";
import { format, isToday, isYesterday } from "date-fns";
import { fr } from "date-fns/locale";
import { Trash2 } from "lucide-react";
import { deleteInteraction } from "@/app/actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { countsAsAction, type FeedCategory, type FeedChannel, type FeedItem } from "@/lib/feedTypes";

/** Rouge : mail ; bleu : LinkedIn ; violet : appel ; vert : WhatsApp ; orange : modification de fiche. */
const TONE: Record<FeedCategory | FeedChannel, { dot: string; chip: string; label: string }> = {
  mail: { dot: "bg-red-500", chip: "bg-red-50 text-red-800", label: "Mail" },
  linkedin: { dot: "bg-blue-600", chip: "bg-blue-50 text-blue-800", label: "LinkedIn" },
  call: { dot: "bg-violet-500", chip: "bg-violet-50 text-violet-800", label: "Appel" },
  whatsapp: { dot: "bg-green-600", chip: "bg-green-50 text-green-800", label: "WhatsApp" },
  exchange: { dot: "bg-teal-500", chip: "bg-teal-50 text-teal-800", label: "Échange" },
  note: { dot: "bg-slate-400", chip: "bg-slate-100 text-slate-700", label: "Note" },
  status: { dot: "bg-slate-400", chip: "bg-slate-100 text-slate-700", label: "Statut" },
  task: { dot: "bg-slate-300", chip: "bg-slate-100 text-slate-600", label: "Tâche" },
  record: { dot: "bg-orange-500", chip: "bg-orange-50 text-orange-800", label: "Fiche" },
};

/** Avant et après de chaque champ modifié. */
function ChangeList({ changes }: { changes: NonNullable<FeedItem["changes"]> }) {
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-xs">
      {changes.map((c, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-1">
          <span className="font-semibold text-slate-600">{c.field} :</span>
          {c.before !== null && <span className="text-slate-400 line-through decoration-slate-300">{c.before}</span>}
          {c.before !== null && c.after !== null && <span className="text-slate-400">→</span>}
          {c.after !== null ? <span className="text-slate-800">{c.after}</span> : <span className="italic text-slate-400">(vide)</span>}
        </li>
      ))}
    </ul>
  );
}

const dayTitle = (d: Date) => (isToday(d) ? "Aujourd'hui" : isYesterday(d) ? "Hier" : format(d, "EEEE d MMMM yyyy", { locale: fr }));

/**
 * Frise d'historique groupée par jour : qui (personne de l'équipe, prospect ou CRM automatique), quoi, sur quelle fiche, avec le détail
 * des modifications (avant → après). `showCompany` : vue globale (lien vers chaque fiche) ; `canDelete` : fiche entreprise (suppression
 * d'une entrée d'historique, elle-même tracée). `personHref` : lien qui filtre sur une personne.
 */
export function HistoryTimeline({
  items,
  showCompany = false,
  canDelete = false,
  personHref,
  empty = "Rien dans l'historique pour ces filtres.",
}: {
  items: FeedItem[];
  showCompany?: boolean;
  canDelete?: boolean;
  personHref?: (userId: string) => string;
  empty?: string;
}) {
  if (!items.length) return <p className="text-sm text-slate-500">{empty}</p>;
  const days: { key: string; date: Date; items: FeedItem[] }[] = [];
  for (const it of items) {
    const d = new Date(it.at);
    const key = format(d, "yyyy-MM-dd");
    const last = days.at(-1);
    if (last?.key === key) last.items.push(it);
    else days.push({ key, date: d, items: [it] });
  }
  return (
    <div className="flex flex-col gap-5">
      {days.map((day) => (
        <section key={day.key}>
          <h3 className="sticky top-[calc(var(--header-h,4rem)+0.25rem)] z-[1] mb-2 inline-block rounded-full bg-slate-100 px-3 py-0.5 text-xs font-semibold capitalize text-slate-600">
            {dayTitle(day.date)} · {day.items.filter(countsAsAction).length}
          </h3>
          <ol className="flex flex-col">
            {day.items.map((it) => {
              const tone = TONE[it.channel ?? it.category];
              const long = (it.detail?.length ?? 0) > 400;
              // Au-delà de 3 champs, le détail se déplie : une fiche enrichie ne prend pas tout l'écran.
              const fold = (it.changes?.length ?? 0) > 3;
              return (
                <li key={it.id} className={`relative flex gap-3 border-l-2 py-2 pl-4 ${it.deleted ? "border-red-200" : "border-slate-200"}`}>
                  <span className={`absolute -left-[5px] top-3.5 h-2 w-2 rounded-full ${it.deleted ? "bg-red-500" : tone.dot}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="tabular-nums">{format(new Date(it.at), "HH:mm")}</span>
                      <span className={`rounded px-1.5 py-px font-semibold ${it.deleted ? "bg-red-50 text-red-700" : tone.chip}`}>{it.deleted ? "Suppression" : tone.label}</span>
                      {it.who.kind === "team" && it.who.id && personHref ? (
                        <Link href={personHref(it.who.id)} className="font-semibold text-slate-700 hover:underline" title={`Tout ce qu'a fait ${it.who.name}`}>
                          {it.who.name}
                        </Link>
                      ) : (
                        <span className={`font-semibold ${it.who.kind === "auto" ? "italic text-slate-400" : it.who.kind === "prospect" ? "text-emerald-700" : "text-slate-700"}`}>
                          {it.who.kind === "prospect" ? `${it.who.name} (prospect)` : it.who.name}
                        </span>
                      )}
                      {showCompany && it.company && (
                        <>
                          <span aria-hidden>·</span>
                          {it.company.id ? (
                            <Link href={`/companies/${it.company.id}#historique`} className="font-medium text-blue-800 hover:underline">
                              {it.company.name}
                            </Link>
                          ) : (
                            <span className="text-slate-600">{it.company.name}</span>
                          )}
                        </>
                      )}
                      {it.contactName && <span>· {it.contactName}</span>}
                      {canDelete && it.interactionId && (
                        <ConfirmButton
                          action={deleteInteraction.bind(null, it.interactionId)}
                          message="Supprimer cette entrée de l'historique ? (la suppression restera visible dans l'historique)"
                          className="ml-1 inline-flex items-center gap-1 text-red-600 opacity-60 hover:opacity-100"
                        >
                          <Trash2 aria-hidden className="h-3.5 w-3.5" />
                          <span className="sr-only">Supprimer</span>
                        </ConfirmButton>
                      )}
                    </div>
                    <p className={`mt-0.5 text-sm font-medium ${it.deleted ? "text-red-800" : "text-slate-900"}`}>{fold ? `${it.title.split(" : ")[0]} : ${it.changes!.length} champs` : it.title}</p>
                    {it.detail &&
                      (long ? (
                        <details className="mt-0.5 text-sm text-slate-700">
                          <summary className="cursor-pointer whitespace-pre-wrap">{it.detail.slice(0, 280)}… <span className="text-xs font-semibold text-blue-800">voir tout</span></summary>
                          <p className="mt-1 whitespace-pre-wrap">{it.detail}</p>
                        </details>
                      ) : (
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-700">{it.detail}</p>
                      ))}
                    {it.changes && it.changes.length > 0 && (fold ? <details className="mt-0.5"><summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-900">Voir le détail</summary><ChangeList changes={it.changes} /></details> : <ChangeList changes={it.changes} />)}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
