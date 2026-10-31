import Link from "next/link";
import { redirect } from "next/navigation";
import { addWeeks, format, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { Download, FileText, Trash2 } from "lucide-react";
import { currentUser } from "@/lib/currentUser";
import { weekOf } from "@/lib/weekly";
import { REPORT_TO, SECTION_TITLES, buildWeekReport, getExtras, reportTitle, weekKey, type Block, type SectionId } from "@/lib/weekReport";
import { addReportImprovement, removeReportImprovement, saveReportNote } from "@/app/actions";
import { btn, card, field, fieldLabel, pageTitle, textarea } from "@/lib/ui";
import { SpaceNav } from "@/components/SpaceNav";
import { SendReportForm } from "@/components/SendReportForm";

export const metadata = { title: "Compte rendu" };

export const dynamic = "force-dynamic";

function Delta({ value, before }: { value: number | string; before?: number }) {
  if (before === undefined || typeof value !== "number") return null;
  const d = value - before;
  return (
    <span className={`text-xs font-semibold ${d > 0 ? "text-emerald-700" : d < 0 ? "text-red-600" : "text-slate-400"}`} title={`Semaine précédente : ${before}`}>
      {d > 0 ? `+${d}` : d < 0 ? d : "="}
    </span>
  );
}

function ReportBlock({ b }: { b: Block }) {
  if (b.kind === "kpis")
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {b.items.map((k) => (
          <div key={k.label} className="rounded-lg bg-slate-50 px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-semibold tabular-nums text-slate-900">{k.value}</span>
              <Delta value={k.value} before={k.before} />
            </div>
            <p className="text-xs text-slate-500">{k.label}</p>
          </div>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={fieldLabel}>{b.title}</h3>
      {b.kind === "bullets" ? (
        b.items.length ? (
          <ul className="flex flex-col gap-1 text-sm text-slate-800">
            {b.items.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden className="text-slate-400">•</span>
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-400">{b.empty}</p>
        )
      ) : b.rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                {b.head.map((h) => (
                  <th key={h} className="whitespace-nowrap px-2 py-1 font-semibold first:pl-0">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i} className="border-t border-slate-100">
                  {r.map((c, j) => (
                    <td key={j} className={`px-2 py-1 first:pl-0 ${j > 0 ? "tabular-nums" : ""}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-slate-400">{b.empty}</p>
      )}
    </div>
  );
}

function NoteForm({ week, section, value }: { week: string; section: SectionId | "general"; value?: string }) {
  return (
    <form action={saveReportNote.bind(null, week, section)} className="flex flex-col gap-2 border-t border-slate-100 pt-4" data-testid={`report-note-${section}`}>
      <label className={fieldLabel} htmlFor={`note-${section}`}>
        {section === "general" ? "Notes générales" : `Notes à la main — ${SECTION_TITLES[section]}`}
      </label>
      <textarea id={`note-${section}`} name="text" rows={3} defaultValue={value ?? ""} placeholder="Ce que les chiffres ne disent pas : contexte, décisions, à retenir…" className={textarea} />
      <button className={`${btn("secondary", "sm")} self-start`}>Enregistrer la note</button>
    </form>
  );
}

/** Compte rendu de la semaine : Tri, Prospection, Clients, améliorations et notes ; en PDF à voir, télécharger ou envoyer. Administrateurs seulement. */
export default async function RapportPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "RESTRICTED") redirect("/semaine");
  const sp = await searchParams;
  const parsed = sp.s && /^\d{4}-\d{2}-\d{2}$/.test(sp.s) ? new Date(`${sp.s}T12:00`) : new Date();
  const { start } = weekOf(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
  const current = weekOf(new Date()).start.getTime() === start.getTime();
  const week = weekKey(start);
  const [report, extras] = await Promise.all([buildWeekReport(start), getExtras(start)]);
  const pdf = `/semaine/rapport/pdf?s=${week}`;

  return (
    <div className="flex flex-col gap-5" data-testid="week-report">
      <SpaceNav space="pilotage" />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/semaine?s=${week}`} className="text-sm font-medium text-slate-500 hover:text-slate-900">
            ← Objectifs de la semaine
          </Link>
          <h1 className={pageTitle}>Compte rendu</h1>
          <p className="text-sm text-slate-500">
            {reportTitle(report.start, report.end)}
            {current ? " · semaine en cours" : ""}
          </p>
        </div>
        <nav className="flex items-center gap-1" aria-label="Semaines">
          <Link href={`/semaine/rapport?s=${weekKey(subWeeks(start, 1))}`} className={btn("secondary", "sm")}>
            ‹ Précédente
          </Link>
          {!current && (
            <Link href={`/semaine/rapport?s=${weekKey(addWeeks(start, 1))}`} className={btn("secondary", "sm")}>
              Suivante ›
            </Link>
          )}
        </nav>
      </header>

      <section className={`${card} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <a href={pdf} target="_blank" rel="noopener noreferrer" className={btn("secondary", "sm")} data-testid="report-pdf">
            <FileText aria-hidden className="mr-1.5 h-4 w-4" />
            Voir le PDF
          </a>
          <a href={`${pdf}&download=1`} className={btn("secondary", "sm")}>
            <Download aria-hidden className="mr-1.5 h-4 w-4" />
            Télécharger
          </a>
        </div>
        <div className="flex flex-col items-end gap-1">
          <SendReportForm week={week} to={extras.sent?.to ?? REPORT_TO} />
          {extras.sent && (
            <p className="text-xs text-slate-500" data-testid="report-sent">
              Envoyé à {extras.sent.to} le {format(new Date(extras.sent.at), "d MMM 'à' HH:mm", { locale: fr })} par {extras.sent.by}
            </p>
          )}
        </div>
      </section>

      {report.sections.map((s) => (
        <section key={s.id} className={`${card} flex flex-col gap-5 p-5`} data-testid={`report-${s.id}`}>
          <h2 className="text-lg font-semibold text-slate-900">{s.title}</h2>
          {s.blocks.map((b, i) => (
            <ReportBlock key={i} b={b} />
          ))}
          <NoteForm week={week} section={s.id} value={extras.notes[s.id]} />
        </section>
      ))}

      <section className={`${card} flex flex-col gap-5 p-5`} data-testid="report-improvements">
        <h2 className="text-lg font-semibold text-slate-900">Améliorations</h2>
        <div className="flex flex-col gap-2">
          <h3 className={fieldLabel}>Liste d&apos;améliorations</h3>
          {extras.improvements.length ? (
            <ul className="flex flex-col gap-1.5">
              {extras.improvements.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
                  <span>
                    {i.text} <span className="text-xs text-slate-400">· {i.by}</span>
                  </span>
                  <form action={removeReportImprovement.bind(null, week, i.id)}>
                    <button title="Retirer" aria-label={`Retirer : ${i.text}`} className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">Aucune amélioration notée pour cette semaine.</p>
          )}
          <form action={addReportImprovement.bind(null, week)} className="flex gap-2">
            <input name="text" required placeholder="Ajouter une amélioration…" aria-label="Nouvelle amélioration" className={`${field} min-w-0 flex-1`} />
            <button className={btn("primary", "sm")}>Ajouter</button>
          </form>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className={fieldLabel}>Pistes proposées d&apos;après les chiffres</h3>
          {report.suggestions.length ? (
            <ul className="flex flex-col gap-1.5">
              {report.suggestions.map((t) => (
                <li key={t} className="flex items-start justify-between gap-3 text-sm text-slate-800">
                  <span className="flex gap-2">
                    <span aria-hidden className="text-slate-400">•</span>
                    {t}
                  </span>
                  {!extras.improvements.some((i) => i.text === t) && (
                    <form action={addReportImprovement.bind(null, week)}>
                      <input type="hidden" name="text" value={t} />
                      <button className={btn("ghost", "sm")}>+ À la liste</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">Rien à signaler.</p>
          )}
        </div>
      </section>

      <section className={`${card} p-5`}>
        <NoteForm week={week} section="general" value={extras.notes.general} />
      </section>
    </div>
  );
}
