"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { bulkAssignOwner, bulkDelete, bulkPlanTasks, bulkUpdateStatus, startProspectSession } from "@/app/actions";
import {
  calendarEntryTypeLabels,
  companyCmsColors,
  companyCmsLabels,
  companyRelevanceColors,
  companyRelevanceLabels,
  pipelineStatusLabels,
  pipelineStatusOrder,
  pipelineStatusSolid,
} from "@/lib/labels";
import type { CalendarEntryType, CompanyCms, CompanyRelevance, PipelineStatus } from "@/generated/prisma";

export type Row = {
  id: string;
  name: string;
  sector: string | null;
  city: string | null;
  department: string | null;
  score: number | null;
  revenue: number | null;
  status: PipelineStatus;
  contactName: string | null;
  contactRole: string | null;
  contactCount: number;
  assignedToName: string | null;
  tags: string[];
  cms: CompanyCms | null;
  relevance: CompanyRelevance | null;
};

export type UserOption = { id: string; displayName: string };

export type Column = { key: string; label: string; href: string; arrow: string };

const input = "border border-black/15 rounded-md px-2 py-1.5 text-sm bg-white";
const btn = "rounded-md bg-blue-950 text-white text-sm px-3 py-1.5 hover:bg-blue-900 disabled:opacity-50";

function formatRevenue(n: number | null) {
  if (!n) return "—";
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} k€`;
  return `${n} €`;
}

export function CompaniesTable({
  rows,
  columns,
  total,
  filterQuery,
  users,
  canLaunch = false,
}: {
  rows: Row[];
  columns: Column[];
  total: number;
  filterQuery: string;
  users: UserOption[];
  /** Peut lancer une session de prospection avec la sélection (pas les profils restreints). */
  canLaunch?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allResults, setAllResults] = useState(false);
  const [status, setStatus] = useState<PipelineStatus>("TO_CALL");
  const [assignee, setAssignee] = useState<string>(users[0]?.id ?? "");
  const [taskType, setTaskType] = useState<CalendarEntryType>("CALL");
  const [taskDate, setTaskDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [perDay, setPerDay] = useState(25);
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pageIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const count = allResults ? total : selected.size;
  const target = () => (allResults ? { filter: filterQuery } : { ids: [...selected] });

  function toggle(id: string) {
    setAllResults(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllOnPage() {
    setAllResults(false);
    setSelected(allOnPage ? new Set() : new Set(pageIds));
  }

  function reset() {
    setSelected(new Set());
    setAllResults(false);
  }

  /** Ouvre le cockpit sur les entreprises cochées (une tâche du canal est créée ou reprise pour chacune). */
  function launch(channel: "EMAIL" | "LINKEDIN" | "CALL") {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      try {
        const r = await startProspectSession(target(), channel);
        if (!r.ok) return setError(r.error);
        router.push(`/prospecter?canal=${r.channel}&session=${r.sessionId}`);
      } catch {
        setError("Échec : lancement de la session");
      }
    });
  }

  function run(label: string, fn: () => Promise<string>) {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      try {
        setMessage(await fn());
        reset();
      } catch {
        setMessage(`Échec : ${label}`);
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {count > 0 && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 flex flex-col gap-3 text-sm">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-medium">
              {count.toLocaleString("fr-FR")} fiche(s) sélectionnée(s)
              {allResults ? " (tous les résultats)" : ""}
            </span>
            {!allResults && allOnPage && total > selected.size && (
              <button className="underline text-blue-900" onClick={() => setAllResults(true)}>
                Sélectionner les {total.toLocaleString("fr-FR")} résultats
              </button>
            )}
            <button className="text-slate-600 underline ml-auto" onClick={reset}>
              Tout désélectionner
            </button>
          </div>

          {canLaunch && (
            <div className="flex items-center gap-3 flex-wrap rounded-lg border-2 border-violet-300 bg-violet-50 px-3 py-2.5">
              <span className="font-semibold text-violet-950">Lancer une session avec ces entreprises</span>
              {(
                [
                  ["EMAIL", "Mails", "bg-red-600 hover:bg-red-700"],
                  ["LINKEDIN", "LinkedIn", "bg-blue-950 hover:bg-blue-900"],
                  ["CALL", "Cold calls", "bg-violet-600 hover:bg-violet-700"],
                ] as const
              ).map(([channel, label, color]) => (
                <button
                  key={channel}
                  type="button"
                  disabled={pending}
                  onClick={() => launch(channel)}
                  className={`rounded-md text-white text-sm font-semibold px-3.5 py-1.5 disabled:opacity-60 ${color}`}
                >
                  {pending ? "…" : label}
                </button>
              ))}
              <span className="text-xs text-slate-600">
                Ouvre le cockpit sur ce lot, les plus pertinentes d&apos;abord{count > 200 ? " (200 entreprises maximum par session)" : ""}.
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-x-6 gap-y-3 items-end">
            <div className="flex items-center gap-2">
              <select className={input} value={status} onChange={(e) => setStatus(e.target.value as PipelineStatus)}>
                {pipelineStatusOrder.map((s) => (
                  <option key={s} value={s}>{pipelineStatusLabels[s]}</option>
                ))}
              </select>
              <button
                className={btn}
                disabled={pending}
                onClick={() =>
                  run("changement de statut", async () => {
                    const r = await bulkUpdateStatus(target(), status);
                    return `${r.changed} fiche(s) passée(s) en « ${pipelineStatusLabels[status]} ».`;
                  })
                }
              >
                Changer le statut
              </button>
            </div>

            {users.length > 0 && (
              <div className="flex items-center gap-2">
                <select className={input} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName}</option>
                  ))}
                  <option value="">Non assigné</option>
                </select>
                <button
                  className={btn}
                  disabled={pending}
                  onClick={() => {
                    const user = users.find((u) => u.id === assignee);
                    run("assignation", async () => {
                      const r = await bulkAssignOwner(target(), assignee || null);
                      return `${r.changed} fiche(s) assignée(s) à ${user ? user.displayName : "personne"}.`;
                    });
                  }}
                >
                  Assigner
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 flex-wrap">
              <select className={input} value={taskType} onChange={(e) => setTaskType(e.target.value as CalendarEntryType)}>
                {Object.entries(calendarEntryTypeLabels).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              <input type="date" className={input} value={taskDate} onChange={(e) => setTaskDate(e.target.value)} />
              <label className="flex items-center gap-1 text-xs">
                <input type="number" min={1} className={`${input} w-16`} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />
                / jour
              </label>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={skipWeekends} onChange={(e) => setSkipWeekends(e.target.checked)} />
                sans week-ends
              </label>
              <button
                className={btn}
                disabled={pending || !taskDate}
                onClick={() =>
                  run("planification", async () => {
                    const r = await bulkPlanTasks(target(), { type: taskType, date: taskDate, perDay, skipWeekends });
                    return `${r.created} tâche(s) planifiée(s) sur ${r.days} jour(s).`;
                  })
                }
              >
                Planifier
              </button>
            </div>

            <button
              className="rounded-md border border-red-300 text-red-700 bg-white text-sm px-3 py-1.5 hover:bg-red-50 disabled:opacity-50"
              disabled={pending}
              onClick={() => {
                if (!confirm(`Supprimer définitivement ${count.toLocaleString("fr-FR")} fiche(s) et tout leur historique ?`)) return;
                run("suppression", async () => {
                  const r = await bulkDelete(target());
                  return `${r.deleted} fiche(s) supprimée(s).`;
                });
              }}
            >
              Supprimer
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      {message && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">{message}</p>}

      <div className="rounded-lg border border-black/10 bg-white overflow-x-auto">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Aucune entreprise pour ces filtres.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="pl-4 pr-1 py-3 w-8">
                  <input type="checkbox" checked={allOnPage} onChange={toggleAllOnPage} aria-label="Tout sélectionner sur la page" />
                </th>
                {columns.slice(0, 1).map((c) => <Th key={c.key} c={c} />)}
                <th className="px-3 py-3 font-medium">Contact principal</th>
                <th className="px-3 py-3 font-medium">Assigné</th>
                {columns.slice(1).map((c) => <Th key={c.key} c={c} />)}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10">
              {rows.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => router.push(`/companies/${r.id}`)}
                  className={`cursor-pointer ${selected.has(r.id) || allResults ? "bg-blue-50" : "hover:bg-slate-50"}`}
                >
                  <td className="pl-4 pr-1 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={allResults || selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Sélectionner ${r.name}`} />
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/companies/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                    {(r.cms || r.relevance || r.tags.length > 0) && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {r.relevance && (
                          <span className={`rounded-full text-[10px] font-bold px-2 py-0.5 ${companyRelevanceColors[r.relevance].bg} ${companyRelevanceColors[r.relevance].text}`}>
                            {companyRelevanceLabels[r.relevance]}
                          </span>
                        )}
                        {r.cms && (
                          <span className={`rounded-full text-[10px] font-bold px-2 py-0.5 ${companyCmsColors[r.cms].bg} ${companyCmsColors[r.cms].text}`}>
                            {companyCmsLabels[r.cms]}
                          </span>
                        )}
                        {r.tags.map((tag) => (
                          <span key={tag} className="rounded-full bg-slate-100 text-slate-600 text-[10px] px-2 py-0.5">{tag}</span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {r.contactName ? (
                      <>
                        {r.contactName}
                        {r.contactRole && <span className="block text-xs text-slate-400">{r.contactRole}</span>}
                        {r.contactCount > 1 && <span className="text-xs text-slate-400"> +{r.contactCount - 1}</span>}
                      </>
                    ) : "—"}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {r.assignedToName ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700">
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-slate-700 text-[9px] font-semibold">
                          {r.assignedToName.charAt(0).toUpperCase()}
                        </span>
                        {r.assignedToName}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="px-3 py-3 text-slate-600">{r.sector ?? "—"}</td>
                  <td className="px-3 py-3 text-slate-600">
                    {r.city ?? "—"}
                  </td>
                  <td className="px-3 py-3 text-slate-600">{formatRevenue(r.revenue)}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-block rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap shadow-sm ${pipelineStatusSolid[r.status].bg} ${pipelineStatusSolid[r.status].text}`}>
                      {pipelineStatusLabels[r.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Th({ c }: { c: Column }) {
  return (
    <th className="px-3 py-3 font-medium whitespace-nowrap">
      <Link href={c.href} className="hover:text-slate-900">
        {c.label} <span className="text-slate-400">{c.arrow}</span>
      </Link>
    </th>
  );
}
