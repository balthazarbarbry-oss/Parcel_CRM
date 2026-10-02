"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { moveEntries, updateCalendarEntryStatus } from "@/app/actions";
import { calendarEntryStatusLabels } from "@/lib/labels";
import { formatDuration } from "@/lib/sessions";
import { VoletDot } from "@/components/VoletBadge";
import { LinkedText } from "@/components/LinkedText";
import type { BoardDay } from "@/lib/calendarData";

function OwnerTag({ name }: { name: string }) {
  return (
    <span
      title={name}
      className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-slate-700 text-[9px] font-semibold align-middle ml-1"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export function CalendarBoard({ days, mode }: { days: BoardDay[]; mode: "week" | "month" }) {
  const [over, setOver] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const month = mode === "month";

  function drop(dayKey: string, raw: string) {
    setOver(null);
    let ids: string[] = [];
    try {
      ids = JSON.parse(raw).ids ?? [];
    } catch {
      return;
    }
    if (!ids.length) return;
    startTransition(async () => {
      try {
        const r = await moveEntries(ids, dayKey);
        setMessage(`${r.moved} tâche(s) déplacée(s).`);
      } catch {
        setMessage("Échec du déplacement.");
      }
    });
  }

  const dragProps = (ids: string[]) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData("text/plain", JSON.stringify({ ids }));
      e.dataTransfer.effectAllowed = "move";
    },
  });

  return (
    <div className="flex flex-col gap-2">
      {message && <p className="text-xs text-emerald-700">{message}</p>}
      <div className={`grid grid-cols-1 md:grid-cols-7 gap-3 ${pending ? "opacity-70" : ""}`}>
        {days.map((day) => (
          <div
            key={day.key}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(day.key);
            }}
            onDragLeave={() => setOver((o) => (o === day.key ? null : o))}
            onDrop={(e) => drop(day.key, e.dataTransfer.getData("text/plain"))}
            className={`rounded-lg border-2 p-3 flex flex-col gap-2 transition-colors ${month ? "min-h-[190px]" : "min-h-[320px] p-4 gap-2.5"} ${
              over === day.key
                ? "border-blue-500 bg-blue-100"
                : day.isToday
                  ? "border-blue-950 bg-blue-50"
                  : day.inMonth
                    ? "border-slate-300 bg-white"
                    : "border-black/5 bg-slate-50 opacity-60"
            }`}
          >
            <Link
              href={`/calendar?date=${day.key}`}
              className="font-bold text-slate-900 capitalize hover:text-blue-800"
              title="Voir la semaine"
            >
              <span className={month ? "text-xs text-slate-600" : "text-sm font-semibold text-slate-600 block"}>{day.weekday} </span>
              <span className={month ? "text-xl" : "text-3xl"}>{day.dayNum}</span>
            </Link>

            {day.sessions.map((s) => {
              const done = s.doneCount;
              const label = `${s.title} · ${done > 0 ? `${done}/${s.ids.length}` : s.ids.length}`;
              if (month) {
                return (
                  <div key={s.key} {...dragProps(s.ids)} className={`rounded px-1.5 py-0.5 text-[11px] text-white cursor-grab truncate ${s.header}`} title={`${label} · ≈ ${formatDuration(s.ids.length * s.minutesPerTask)}`}>
                    {label}
                  </div>
                );
              }
              return (
                <details key={s.key} {...dragProps(s.ids)} className="rounded-md overflow-hidden border border-black/10 bg-white text-xs cursor-grab">
                  <summary className={`px-2 py-1.5 cursor-pointer text-white font-medium ${s.header}`}>
                    {label} · ≈ {formatDuration(s.ids.length * s.minutesPerTask)}
                  </summary>
                  <ul className="p-2 flex flex-col gap-1.5">
                    {s.tasks.map((t) => (
                      <li key={t.id} className="flex flex-col gap-0.5">
                        <span className={t.status === "DONE" ? "line-through text-slate-400" : ""}>
                          <VoletDot volet={t.volet} className="mr-1.5 align-middle" />
                          {t.companyId ? <Link href={`/companies/${t.companyId}`} className="hover:underline">{t.company}</Link> : <span>{t.company}</span>}
                          {t.contact && <span className="text-slate-500"> — {t.contact}</span>}
                          {t.ownerName && <OwnerTag name={t.ownerName} />}
                        </span>
                        <span className="flex gap-2">
                          {t.treat ? (
                            <Link href={t.treat} className="font-semibold text-blue-800 hover:underline">Traiter →</Link>
                          ) : (
                            t.status !== "DONE" && (
                              <button className="text-emerald-700 hover:underline" onClick={() => startTransition(() => updateCalendarEntryStatus(t.id, "DONE"))}>Fait</button>
                            )
                          )}
                          {t.status !== "DONE" && (
                            <button className="text-slate-500 hover:text-red-600 hover:underline" onClick={() => startTransition(() => updateCalendarEntryStatus(t.id, "CANCELLED"))}>Annuler</button>
                          )}
                        </span>
                      </li>
                    ))}
                    {s.more > 0 && (
                      <li className="text-slate-500">
                        + {s.more} autre{s.more > 1 ? "s" : ""} tâche{s.more > 1 ? "s" : ""} (à traiter depuis Aujourd&apos;hui ou Prospecter)
                      </li>
                    )}
                  </ul>
                </details>
              );
            })}

            {day.entries.map((e) =>
              month ? (
                <div key={e.id} {...dragProps([e.id])} className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-950 cursor-grab truncate" title={`${e.time} ${e.typeLabel} – ${e.company}`}>
                  <VoletDot volet={e.volet} className="mr-1 align-middle" />
                  {e.time} {e.company}
                </div>
              ) : (
                <div key={e.id} {...dragProps([e.id])} className="rounded-md border border-blue-200 bg-white p-2 text-xs flex flex-col gap-1 cursor-grab">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium flex items-center gap-1.5">
                      <VoletDot volet={e.volet} />
                      {e.time} · {e.typeLabel}
                    </span>
                    <span className={e.status === "DONE" ? "text-emerald-600" : "text-slate-500"}>{calendarEntryStatusLabels[e.status]}</span>
                  </div>
                  {e.companyId ? <Link href={`/companies/${e.companyId}`} className="hover:underline">{e.company}</Link> : <span className="font-medium">{e.company}</span>}
                  {e.contact && <span className="text-slate-500">{e.contact}</span>}
                  {e.notes && <LinkedText text={e.notes} className="text-slate-500" />}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {e.synced ? (
                      <span className="text-emerald-700" title="Synchronisé avec Google Agenda">✓ Google</span>
                    ) : (
                      <a href={e.gcalUrl} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline">+ Google Agenda</a>
                    )}
                    {e.treat ? (
                      <Link href={e.treat} className="font-semibold text-blue-800 hover:underline">Traiter →</Link>
                    ) : (
                      e.status !== "DONE" && (
                        <button className="text-emerald-700 hover:underline" onClick={() => startTransition(() => updateCalendarEntryStatus(e.id, "DONE"))}>Fait</button>
                      )
                    )}
                    {e.status !== "DONE" && (
                      <button className="text-slate-500 hover:text-red-600 hover:underline" onClick={() => startTransition(() => updateCalendarEntryStatus(e.id, "CANCELLED"))}>Annuler</button>
                    )}
                  </div>
                </div>
              )
            )}

            {day.external.map((x) => (
              <div key={x.id} className={`rounded border border-slate-200 bg-slate-100 text-slate-600 truncate ${month ? "px-1.5 py-0.5 text-[11px]" : "p-2 text-xs"}`} title={`Google Agenda de ${x.ownerName} : ${x.title}`}>
                {x.time && <span className="mr-1">{x.time}</span>}
                {x.title} <span className="text-slate-400">({x.ownerName})</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-400">Glisse une tâche ou une session sur un autre jour pour la déplacer.</p>
    </div>
  );
}
