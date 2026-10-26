"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { moveEntries, resizeEntry, scheduleEntry, updateCalendarEntryStatus } from "@/app/actions";
import { layoutColumns, type AgendaAllDay, type AgendaEvent } from "@/lib/agendaData";
import type { BoardSession } from "@/lib/calendarData";
import { formatDuration } from "@/lib/sessions";
import { BLOCK_TONE, SESSION_TONE, hhmm, toneOf } from "./agendaStyle";
import { EventDrawer } from "./EventDrawer";
import { QuickCreate } from "./QuickCreate";

export type AgendaDay = { key: string; weekday: string; short: string; dayNum: number; isToday: boolean; inMonth: boolean; sessions: BoardSession[] };
export type AgendaBlock = { channel: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP"; dayKey: string; startMin: number; endMin: number; count: number };
export type AgendaPerson = { id: string; name: string; color: string };

type Props = {
  view: "day" | "week" | "month" | "agenda";
  label: string;
  days: AgendaDay[];
  events: AgendaEvent[];
  allDay: AgendaAllDay[];
  blocks: AgendaBlock[];
  fromHour: number;
  toHour: number;
  people: AgendaPerson[];
  showOwners: boolean;
  canEdit: boolean;
  showWeekends: boolean;
  /** Colonnes de la vue Mois : 5 (week-ends masqués) ou 7. */
  monthCols: number;
  defaultOwnerId: string | null;
  /** Personne connectée : seule elle peut ajouter un lien Meet à ses propres événements Google. */
  meId?: string | null;
  nav: { prev: string; next: string; today: string; day: string; week: string; month: string; agenda: string; weekends: string; dayBase: string };
  focusId: string | null;
  /** Agendas cochables (une personne chacun), comme « Mes agendas » de Google Agenda ; absent pour un profil restreint. */
  calendars: { id: string; label: string; color: string; checked: boolean; href: string }[] | null;
  /** Colonne de gauche : mini-calendrier, puis le reste (prochains rendez-vous, créneaux conseillés, légende). */
  miniMonth: React.ReactNode;
  sidebar: React.ReactNode;
};

type Drag =
  | { kind: "event"; id: string; durMin: number; grabMin: number; label: string; dot: string; fromDay: string; fromMin: number }
  | { kind: "session"; ids: string[]; from: string; label: string; dot: string };
/** Bord bas d'un événement tiré (durée) ou créneau balayé sur la grille pour créer (comme dans Google Agenda). */
type Stretch = { kind: "resize"; id: string; dayKey: string; startMin: number; endMin: number } | { kind: "select"; dayKey: string; startMin: number; endMin: number };
type Target = { dayKey: string; min: number | null };
type Toast = { id: number; text: string; undo?: () => void };

const SNAP = 15;

export function AgendaView(p: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Déplacements affichés tout de suite, en attendant la réponse du serveur (oubliés dès que les nouvelles données arrivent).
  const [optimistic, setOptimistic] = useState<{ base: AgendaEvent[]; moved: Record<string, { dayKey: string; startMin: number; durMin?: number }> }>({ base: p.events, moved: {} });
  const moved = useMemo(() => (optimistic.base === p.events ? optimistic.moved : {}), [optimistic, p.events]);
  const [openId, setOpenId] = useState<string | null>(p.focusId);
  const [openEdit, setOpenEdit] = useState(false);
  const [create, setCreate] = useState<{ dayKey: string; time: string; duration?: number } | null>(null);
  const [stretch, setStretch] = useState<Stretch | null>(null);
  const [openSession, setOpenSession] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const hoverRef = useRef<Target | null>(null);
  const dragRef = useRef<{ payload: Drag; x0: number; y0: number; active: boolean } | null>(null);
  // Un glisser se termine par un « clic » du navigateur : on l'ignore pour ne pas ouvrir la fiche ou la création par erreur.
  const suppressClick = useRef(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const toastSeq = useRef(0);

  const HOUR_PX = p.view === "day" ? 64 : 52;
  const ownerColor = useMemo(() => new Map(p.people.map((x) => [x.id, x])), [p.people]);

  const events = useMemo(
    () =>
      p.events.map((e) => {
        const m = moved[e.id];
        if (!m) return e;
        const dur = m.durMin ?? e.endMin - e.startMin;
        return { ...e, dayKey: m.dayKey, startMin: m.startMin, endMin: Math.min(24 * 60, m.startMin + dur), time: hhmm(m.startMin), endTime: hhmm(Math.min(24 * 60, m.startMin + dur)) };
      }),
    [p.events, moved]
  );
  const opened = events.find((e) => e.id === openId) ?? null;

  function toast(text: string, undo?: () => void) {
    const id = ++toastSeq.current;
    setToasts((t) => [...t.slice(-2), { id, text, undo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 6000 : 3500);
  }

  // L'heure actuelle (ligne rouge), calculée dans le navigateur et mise à jour chaque minute.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // À l'ouverture : la grille défile jusqu'à maintenant (ou 8 h).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const d = new Date();
    const target = p.days.some((x) => x.isToday) ? Math.max(p.fromHour, d.getHours() - 1) : Math.max(p.fromHour, 8);
    el.scrollTop = Math.max(0, (target - p.fromHour) * HOUR_PX - 8);
  }, [p.view, p.fromHour, p.days, HOUR_PX]);

  // Raccourcis clavier : ← → pour naviguer, T aujourd'hui, J / S / M pour la vue, N pour créer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)))) return;
      if (create || opened) return;
      const go = (href: string) => router.push(href);
      if (e.key === "ArrowLeft") go(p.nav.prev);
      else if (e.key === "ArrowRight") go(p.nav.next);
      else if (e.key === "t" || e.key === "T") go(p.nav.today);
      else if (e.key === "j" || e.key === "J") go(p.nav.day);
      else if (e.key === "s" || e.key === "S") go(p.nav.week);
      else if (e.key === "m" || e.key === "M") go(p.nav.month);
      else if (e.key === "p" || e.key === "P") go(p.nav.agenda);
      else if (e.key === "w" || e.key === "W") go(p.nav.weekends);
      else if ((e.key === "n" || e.key === "N" || e.key === "c" || e.key === "C") && p.canEdit) {
        e.preventDefault();
        const d = new Date();
        const today = p.days.find((x) => x.isToday)?.key ?? p.days[0]?.key;
        setCreate({ dayKey: today, time: hhmm(Math.min(23 * 60, Math.ceil((d.getHours() * 60 + d.getMinutes()) / 30) * 30)) });
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, p.nav, p.canEdit, p.days, create, opened]);

  useEffect(() => {
    if (!openSession) return;
    const close = (e: MouseEvent) => !(e.target as HTMLElement).closest?.("[data-session]") && setOpenSession(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpenSession(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [openSession]);

  const moveEvent = useCallback(
    (id: string, dayKey: string, startMin: number, undo?: { dayKey: string; startMin: number }) => {
      const ev = p.events.find((e) => e.id === id);
      const back = undo ?? (ev ? { dayKey: ev.dayKey, startMin: moved[id]?.startMin ?? ev.startMin } : null);
      setOptimistic((o) => ({ base: p.events, moved: { ...(o.base === p.events ? o.moved : {}), [id]: { dayKey, startMin } } }));
      return back;
    },
    [p.events, moved]
  );

  function dropEvent(id: string, dayKey: string, startMin: number) {
    const back = moveEvent(id, dayKey, startMin);
    startTransition(async () => {
      try {
        await scheduleEntry(id, dayKey, hhmm(startMin));
        toast(`Déplacé à ${hhmm(startMin)}`, back ? () => {
          moveEvent(id, back.dayKey, back.startMin);
          startTransition(async () => {
            await scheduleEntry(id, back.dayKey, hhmm(back.startMin));
          });
        } : undefined);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Déplacement impossible");
        router.refresh();
      }
    });
  }

  function resizeEvent(id: string, durMin: number) {
    const ev = events.find((e) => e.id === id);
    if (!ev) return;
    const before = ev.endMin - ev.startMin;
    if (before === durMin) return;
    const set = (d: number) => setOptimistic((o) => ({ base: p.events, moved: { ...(o.base === p.events ? o.moved : {}), [id]: { dayKey: ev.dayKey, startMin: ev.startMin, durMin: d } } }));
    set(durMin);
    startTransition(async () => {
      try {
        await resizeEntry(id, durMin);
        toast(`${hhmm(ev.startMin)} – ${hhmm(ev.startMin + durMin)}`, () => {
          set(before);
          startTransition(async () => {
            await resizeEntry(id, before);
          });
        });
      } catch (e) {
        toast(e instanceof Error ? e.message : "Durée non modifiée");
        router.refresh();
      }
    });
  }

  /**
   * Tirer le bord bas d'un événement (durée) ou balayer un créneau vide pour créer (comme dans Google Agenda), au pas de 15 min.
   * Un simple clic sur la grille garde son comportement (création à l'heure cliquée, durée par défaut).
   */
  const beginStretch = (init: Stretch, col: HTMLElement) => (e: React.PointerEvent) => {
    if (!p.canEdit || e.button !== 0 || e.pointerType === "touch") return;
    e.stopPropagation();
    const anchorMin = init.kind === "select" ? init.startMin : init.startMin;
    let current = init;
    let movedEnough = false;
    const y0 = e.clientY;
    const at = (y: number) => {
      const raw = p.fromHour * 60 + ((y - col.getBoundingClientRect().top) / HOUR_PX) * 60;
      return Math.max(p.fromHour * 60, Math.min(p.toHour * 60, Math.round(raw / SNAP) * SNAP));
    };
    const move = (ev: PointerEvent) => {
      if (!movedEnough && Math.abs(ev.clientY - y0) < 5) return;
      movedEnough = true;
      document.body.style.userSelect = "none";
      const m = at(ev.clientY);
      current =
        init.kind === "resize"
          ? { ...init, endMin: Math.max(init.startMin + SNAP, m) }
          : { ...init, startMin: Math.min(anchorMin, m), endMin: Math.max(anchorMin + SNAP, m > anchorMin ? m : anchorMin + SNAP) };
      setStretch(current);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", esc);
      document.body.style.userSelect = "";
      setStretch(null);
      if (!movedEnough) return;
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      if (current.kind === "resize") resizeEvent(current.id, current.endMin - current.startMin);
      else setCreate({ dayKey: current.dayKey, time: hhmm(current.startMin), duration: current.endMin - current.startMin });
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      movedEnough = false;
      up();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", esc);
  };

  function dropSession(ids: string[], from: string, dayKey: string) {
    if (from === dayKey) return;
    startTransition(async () => {
      try {
        const r = await moveEntries(ids, dayKey);
        toast(`${r.moved} tâche${r.moved > 1 ? "s" : ""} déplacée${r.moved > 1 ? "s" : ""}`, () =>
          startTransition(async () => {
            await moveEntries(ids, from);
          })
        );
      } catch {
        toast("Déplacement impossible");
      }
    });
  }

  function dropMonthEvent(id: string, dayKey: string) {
    const ev = events.find((e) => e.id === id);
    if (!ev || ev.dayKey === dayKey) return;
    const back = moveEvent(id, dayKey, ev.startMin);
    startTransition(async () => {
      try {
        await scheduleEntry(id, dayKey, null);
        toast("Déplacé", back ? () => {
          moveEvent(id, back.dayKey, back.startMin);
          startTransition(async () => {
            await scheduleEntry(id, back.dayKey, null);
          });
        } : undefined);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Déplacement impossible");
      }
    });
  }

  /** Où tombe le pointeur : une colonne de la grille horaire (jour + heure) ou une case de jour (vue Mois, bandeau des sessions). */
  const locate = (x: number, y: number, d: Drag): Target | null => {
    const el = document.elementsFromPoint(x, y).find((n) => (n as HTMLElement).dataset?.dropDay) as HTMLElement | undefined;
    if (!el) return null;
    const dayKey = el.dataset.dropDay!;
    if (el.dataset.grid === "1" && d.kind === "event") {
      const raw = p.fromHour * 60 + ((y - el.getBoundingClientRect().top) / HOUR_PX) * 60 - d.grabMin;
      return { dayKey, min: Math.max(p.fromHour * 60, Math.min(p.toHour * 60 - SNAP, Math.round(raw / SNAP) * SNAP)) };
    }
    return { dayKey, min: null };
  };

  function drop(d: Drag, t: Target) {
    if (d.kind === "session") return dropSession(d.ids, d.from, t.dayKey);
    if (t.min !== null) {
      if (t.dayKey === d.fromDay && t.min === d.fromMin) return;
      return dropEvent(d.id, t.dayKey, t.min);
    }
    dropMonthEvent(d.id, t.dayKey);
  }

  /**
   * Glisser à la souris (ou au stylet) : on attrape un événement ou une session, un fantôme suit le pointeur et montre l'heure d'arrivée,
   * la grille défile toute seule près des bords ; Échap annule. Au doigt, un appui ouvre simplement la fiche (le défilement reste libre).
   */
  const beginDrag = (payload: Drag) => (e: React.PointerEvent) => {
    if (!p.canEdit || e.button !== 0 || e.pointerType === "touch") return;
    dragRef.current = { payload, x0: e.clientX, y0: e.clientY, active: false };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", esc);
      const d = dragRef.current;
      dragRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      if (d?.active) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        if (commit && hoverRef.current) drop(d.payload, hoverRef.current);
      }
      hoverRef.current = null;
      setDrag(null);
      setHover(null);
      setCursor(null);
    };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active) {
        if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 5) return;
        d.active = true;
        setDrag(d.payload);
        setOpenSession(null);
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      }
      setCursor({ x: ev.clientX, y: ev.clientY });
      const t = locate(ev.clientX, ev.clientY, d.payload);
      hoverRef.current = t;
      setHover((h) => (h?.dayKey === t?.dayKey && h?.min === t?.min ? h : t));
      const sc = scroller.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right) {
          if (ev.clientY < r.top + 36) sc.scrollTop -= 14;
          else if (ev.clientY > r.bottom - 36) sc.scrollTop += 14;
        }
      }
    };
    const up = () => finish(true);
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", esc);
  };
  const clicked = (fn: () => void) => () => {
    if (suppressClick.current) return;
    fn();
  };

  const minuteAt = (e: React.MouseEvent, el: HTMLElement, durMin = 0) => {
    const y = e.clientY - el.getBoundingClientRect().top;
    const raw = p.fromHour * 60 + (y / HOUR_PX) * 60 - durMin / 2;
    return Math.max(p.fromHour * 60, Math.min(p.toHour * 60 - SNAP, Math.round(raw / SNAP) * SNAP));
  };

  const closeCreate = useCallback(() => setCreate(null), []);
  const closeDrawer = useCallback(() => setOpenId(null), []);

  // Semaine : 5 colonnes (week-ends masqués) ou 7 ; Mois : idem ; Jour : 1.
  const cols = p.view === "day" ? 1 : p.view === "week" ? p.days.length : p.monthCols;
  const hours = Array.from({ length: p.toHour - p.fromHour }, (_, i) => p.fromHour + i);
  const gridH = (p.toHour - p.fromHour) * HOUR_PX;
  const nowMin = now ? now.getHours() * 60 + now.getMinutes() : null;
  const todayKey = p.days.find((d) => d.isToday)?.key ?? null;
  const visibleDays = p.view === "month" ? p.days : p.days.slice(0, p.view === "day" ? 1 : p.days.length);
  const totals = useMemo(() => {
    const crm = events.filter((e) => e.source === "crm" && e.status !== "CANCELLED");
    return { demos: crm.filter((e) => e.type === "DEMO").length, callbacks: crm.filter((e) => e.kind === "callback").length, tasks: p.days.reduce((s, d) => s + d.sessions.reduce((a, x) => a + x.ids.length, 0), 0) };
  }, [events, p.days]);

  const ownerDot = (e: AgendaEvent) => {
    if (!p.showOwners || !e.ownerId) return null;
    const who = ownerColor.get(e.ownerId);
    if (!who) return null;
    return (
      <span title={who.name} className={`ml-auto inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white ${who.color}`}>
        {who.name.charAt(0).toUpperCase()}
      </span>
    );
  };

  const sessionPill = (day: AgendaDay, s: BoardSession, compact: boolean) => {
    const tone = SESSION_TONE[s.key] ?? SESSION_TONE.call;
    const id = `${day.key}:${s.key}`;
    const open = openSession === id;
    const pct = s.ids.length ? Math.round((s.doneCount / s.ids.length) * 100) : 0;
    return (
      <div key={s.key} data-session className="relative">
        <button
          type="button"
          onPointerDown={beginDrag({ kind: "session", ids: s.ids, from: day.key, label: `${s.title} · ${s.ids.length}`, dot: tone.dot })}
          onClick={clicked(() => setOpenSession(open ? null : id))}
          title={`${s.title} · ${s.ids.length} tâche(s) · ≈ ${formatDuration(s.ids.length * s.minutesPerTask)}`}
          className={`group relative flex w-full items-center gap-1.5 overflow-hidden rounded-md px-1.5 text-left font-medium ring-1 transition-colors ${compact ? "py-0.5 text-[11px]" : "py-1 text-xs"} ${tone.pill} ${p.canEdit ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
          <span className="truncate">{s.title}</span>
          <span className="ml-auto shrink-0 tabular-nums opacity-70">{s.doneCount > 0 ? `${s.doneCount}/${s.ids.length}` : s.ids.length}</span>
          <span className={`absolute inset-x-0 bottom-0 h-0.5 ${tone.bar} opacity-60`} style={{ width: `${pct}%` }} />
        </button>
        <div className={`${open ? "block" : "hidden"} absolute left-0 top-full z-30 mt-1 w-72 max-w-[85vw] rounded-xl bg-white p-3 text-xs shadow-2xl ring-1 ring-black/10`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">
              {s.title} · {s.ids.length}
            </p>
            <span className="text-slate-400">≈ {formatDuration(s.ids.length * s.minutesPerTask)}</span>
          </div>
          <Link href={`/prospecter?canal=${tone.canal}&jour=${day.key}`} className="mb-2 flex items-center justify-center rounded-lg bg-blue-950 px-3 py-1.5 font-semibold text-white hover:bg-blue-900">
            Démarrer →
          </Link>
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {s.tasks.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-slate-50">
                <span className={`min-w-0 truncate ${t.status === "DONE" ? "text-slate-400 line-through" : "text-slate-800"}`}>
                  {t.companyId ? <Link href={`/companies/${t.companyId}`} className="hover:underline">{t.company}</Link> : t.company}
                  {t.contact && <span className="text-slate-400"> · {t.contact}</span>}
                  {p.showOwners && t.ownerName && <span className="text-slate-400"> · {t.ownerName}</span>}
                </span>
                <span className="flex shrink-0 gap-2">
                  {t.treat ? (
                    <Link href={t.treat} className="font-semibold text-blue-800 hover:underline">Traiter →</Link>
                  ) : (
                    t.status !== "DONE" && (
                      <button type="button" className="text-emerald-700 hover:underline" onClick={() => startTransition(() => updateCalendarEntryStatus(t.id, "DONE"))}>Fait</button>
                    )
                  )}
                  {t.status !== "DONE" && p.canEdit && (
                    <button type="button" className="text-red-600 hover:underline" title="Supprimer la tâche" onClick={() => startTransition(() => updateCalendarEntryStatus(t.id, "CANCELLED"))}>Supprimer</button>
                  )}
                </span>
              </li>
            ))}
            {s.more > 0 && <li className="px-1.5 text-slate-400">+ {s.more} autre{s.more > 1 ? "s" : ""}, dans la session</li>}
          </ul>
        </div>
      </div>
    );
  };

  const allDayChip = (x: AgendaAllDay) => (
    <div
      key={x.id}
      className={`truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
        x.kind === "holiday" ? "bg-amber-100 text-amber-900" : x.kind === "leave" ? "bg-emerald-100 text-emerald-900" : "bg-slate-100 text-slate-600"
      }`}
      title={x.kind === "holiday" ? `${x.title} : pas de prospection` : x.kind === "leave" ? x.title : `Google Agenda de ${x.ownerName} : ${x.title}`}
    >
      {x.title}
    </div>
  );

  const eventChip = (e: AgendaEvent) => {
    const tone = toneOf(e);
    return (
      <button
        key={e.id}
        type="button"
        onPointerDown={e.source === "crm" && e.status === "PLANNED" ? beginDrag({ kind: "event", id: e.id, durMin: e.endMin - e.startMin, grabMin: 0, label: e.title, dot: tone.dot, fromDay: e.dayKey, fromMin: e.startMin }) : undefined}
        onClick={clicked(() => setOpenId(e.id))}
        title={`${e.time} ${e.typeLabel} · ${e.title}`}
        className={`flex w-full touch-manipulation select-none items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] hover:bg-slate-100 ${drag?.kind === "event" && drag.id === e.id ? "opacity-40" : ""} ${e.status === "DONE" ? "text-slate-400 line-through" : "text-slate-700"}`}
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
        <span className="shrink-0 tabular-nums text-slate-500">{e.time}</span>
        <span className="truncate font-medium">{e.title}</span>
      </button>
    );
  };

  const openNew = () => {
    const d = new Date();
    setCreate({ dayKey: todayKey ?? p.days[0].key, time: hhmm(Math.min(23 * 60, Math.ceil((d.getHours() * 60 + d.getMinutes()) / 30) * 30)) });
  };

  return (
    <div className={`grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)] ${pending ? "cursor-progress" : ""}`}>
      {/* Colonne de gauche, comme Google Agenda : Créer, mini-calendrier, agendas cochables, puis le reste. */}
      <aside className="flex flex-col gap-4">
        {p.canEdit && (
          <button
            type="button"
            onClick={openNew}
            title="Créer (C)"
            className="inline-flex items-center gap-2 self-start rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-md ring-1 ring-slate-200 transition-shadow hover:bg-slate-50 hover:shadow-lg"
          >
            <Plus aria-hidden className="h-5 w-5 text-blue-700" /> Créer
          </button>
        )}
        {p.miniMonth}
        {p.calendars && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Agendas</h2>
            <ul className="flex flex-col gap-1">
              {p.calendars.map((c) => (
                <li key={c.id}>
                  <Link href={c.href} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-sm text-slate-700 hover:bg-slate-50" title={c.checked ? "Masquer cet agenda" : "Afficher cet agenda"}>
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${c.checked ? c.color : "ring-2 ring-inset ring-slate-300"}`}>
                      {c.checked && <Check aria-hidden className="h-3 w-3 text-white" strokeWidth={3} />}
                    </span>
                    <span className="truncate">{c.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {p.sidebar}
      </aside>

    <div className="flex min-w-0 flex-col gap-3">
      {/* Barre d'outils : aujourd'hui, précédent / suivant, période, vues, week-ends. */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={p.nav.today} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50" title="Aujourd'hui (T)">
          Aujourd&apos;hui
        </Link>
        <div className="flex items-center">
          <Link href={p.nav.prev} aria-label="Précédent" title="Précédent (←)" className="rounded-full p-1.5 text-slate-600 hover:bg-slate-100">
            <ChevronLeft aria-hidden className="h-5 w-5" />
          </Link>
          <Link href={p.nav.next} aria-label="Suivant" title="Suivant (→)" className="rounded-full p-1.5 text-slate-600 hover:bg-slate-100">
            <ChevronRight aria-hidden className="h-5 w-5" />
          </Link>
        </div>
        <h2 className="mr-auto text-xl font-semibold capitalize tracking-tight text-slate-900">{p.label}</h2>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm font-medium">
          {([
            ["day", "Jour", "J"],
            ["week", "Semaine", "S"],
            ["month", "Mois", "M"],
            ["agenda", "Planning", "P"],
          ] as const).map(([v, l, k]) => (
            <Link key={v} href={p.nav[v]} title={`${l} (${k})`} className={`rounded-md px-3 py-1 transition-all ${p.view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
              {l}
            </Link>
          ))}
        </div>
        {(p.view === "week" || p.view === "month") && (
          <Link href={p.nav.weekends} title="Afficher ou masquer le samedi et le dimanche (W)" className={`rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ${p.showWeekends ? "bg-slate-100 text-slate-800 ring-slate-200" : "text-slate-500 ring-slate-200 hover:bg-slate-50"}`}>
            {p.showWeekends ? "Masquer les week-ends" : "Afficher les week-ends"}
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="text-xs text-slate-500">
          {totals.demos > 0 && <span className="mr-3">🎥 {totals.demos} démo{totals.demos > 1 ? "s" : ""}</span>}
          {totals.callbacks > 0 && <span className="mr-3">📞 {totals.callbacks} rappel{totals.callbacks > 1 ? "s" : ""} promis</span>}
          {totals.tasks > 0 && <span>✅ {totals.tasks} tâche{totals.tasks > 1 ? "s" : ""} de prospection</span>}
        </p>
      </div>

      {p.view === "agenda" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {p.days.map((d) => {
            const dayEvents = events.filter((e) => e.dayKey === d.key && e.status !== "CANCELLED");
            const dayAll = p.allDay.filter((x) => x.dayKey === d.key);
            if (!dayEvents.length && !dayAll.length && !d.sessions.length) return null;
            return (
              <section key={d.key} className="flex gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0">
                <Link href={`${p.nav.dayBase}&date=${d.key}`} className="flex w-28 shrink-0 items-center gap-2 self-start" title="Voir la journée">
                  <span className={`flex h-9 min-w-9 items-center justify-center rounded-full px-1 text-lg font-semibold ${d.isToday ? "bg-brand text-on-brand" : "text-slate-800"}`}>{d.dayNum}</span>
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    {format(new Date(`${d.key}T12:00`), "MMM", { locale: fr }).replace(".", "")}, {d.short}
                  </span>
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {dayAll.map((x) => allDayChip(x))}
                  {d.sessions.map((x) => sessionPill(d, x, false))}
                  {dayEvents.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => {
                        setOpenEdit(false);
                        setOpenId(e.id);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50"
                    >
                      <span className="w-28 shrink-0 tabular-nums text-slate-500">
                        {e.time} – {e.endTime}
                      </span>
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${toneOf(e).dot}`} />
                      <span className={`min-w-0 truncate font-medium ${e.status === "DONE" ? "text-slate-400 line-through" : "text-slate-900"}`}>{e.title}</span>
                      <span className="hidden min-w-0 truncate text-slate-500 sm:inline">
                        {e.typeLabel}
                        {e.contact ? ` · ${e.contact}` : ""}
                      </span>
                      {ownerDot(e)}
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
          {p.days.every((d) => !d.sessions.length && !events.some((e) => e.dayKey === d.key && e.status !== "CANCELLED") && !p.allDay.some((x) => x.dayKey === d.key)) && (
            <p className="px-4 py-10 text-center text-sm text-slate-500">Rien de prévu sur ces {p.days.length} jours.</p>
          )}
        </div>
      ) : p.view === "month" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="grid border-b border-slate-200 bg-slate-50/80 text-center text-xs font-semibold uppercase tracking-wide text-slate-500" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {p.days.slice(0, cols).map((d) => (
              <div key={d.key} className="py-2">{d.short}</div>
            ))}
          </div>
          <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {p.days.map((d) => {
              const dayEvents = events.filter((e) => e.dayKey === d.key && e.status !== "CANCELLED");
              const dayAll = p.allDay.filter((x) => x.dayKey === d.key);
              const lines = dayAll.length + d.sessions.length + dayEvents.length;
              const room = 4;
              let used = 0;
              const take = <T,>(arr: T[]) => {
                const n = Math.max(0, Math.min(arr.length, room - used));
                used += n;
                return arr.slice(0, n);
              };
              const allShown = take(dayAll);
              const sessShown = take(d.sessions);
              const evShown = take(dayEvents);
              const isOver = hover?.dayKey === d.key;
              return (
                <div
                  key={d.key}
                  data-drop-day={d.key}
                  onDoubleClick={(e) => p.canEdit && e.target === e.currentTarget && setCreate({ dayKey: d.key, time: "10:00" })}
                  className={`group flex min-h-[118px] flex-col gap-0.5 border-b border-r border-slate-100 p-1.5 transition-colors ${isOver && drag ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : d.inMonth ? "bg-white hover:bg-slate-50/60" : "bg-slate-50/70"}`}
                >
                  <div className="flex items-center justify-between">
                    <Link
                      href={`${p.nav.dayBase}&date=${d.key}`}
                      className={`flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm font-semibold transition-colors ${d.isToday ? "bg-brand text-on-brand" : d.inMonth ? "text-slate-800 hover:bg-slate-100" : "text-slate-400 hover:bg-slate-100"}`}
                      title="Voir la journée"
                    >
                      {d.dayNum}
                    </Link>
                    {p.canEdit && (
                      <button type="button" onClick={() => setCreate({ dayKey: d.key, time: "10:00" })} aria-label="Ajouter ce jour-là" className="rounded p-0.5 text-slate-300 opacity-0 transition-opacity hover:bg-slate-100 hover:text-slate-600 group-hover:opacity-100">
                        <Plus aria-hidden className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {allShown.map((x) => allDayChip(x))}
                  {sessShown.map((s) => sessionPill(d, s, true))}
                  {evShown.map((e) => eventChip(e))}
                  {lines > used && (
                    <Link href={`${p.nav.dayBase}&date=${d.key}`} className="px-1.5 text-[11px] font-semibold text-slate-500 hover:text-blue-800">
                      + {lines - used} de plus
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Téléphone, vue Semaine : une liste par jour, plus lisible que 7 colonnes étroites. */}
          {p.view === "week" && (
            <div className="flex flex-col gap-2 md:hidden">
              {visibleDays.map((d) => {
                const dayEvents = events.filter((e) => e.dayKey === d.key && e.status !== "CANCELLED");
                const empty = !dayEvents.length && !d.sessions.length;
                return (
                  <section key={d.key} className={`rounded-xl border bg-white p-3 ${d.isToday ? "border-blue-950/40 ring-1 ring-blue-950/10" : "border-slate-200"}`}>
                    <Link href={`${p.nav.dayBase}&date=${d.key}`} className="mb-1.5 flex items-baseline gap-2">
                      <span className={`text-lg font-bold ${d.isToday ? "text-blue-950" : "text-slate-800"}`}>{d.dayNum}</span>
                      <span className="text-sm capitalize text-slate-500">{d.weekday}</span>
                    </Link>
                    {empty ? (
                      <p className="text-xs text-slate-400">Rien de prévu</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {d.sessions.map((s) => sessionPill(d, s, false))}
                        {dayEvents.map((e) => eventChip(e))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          <div className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${p.view === "week" ? "hidden md:block" : ""}`}>
            {/* En-têtes des jours + tâches sans heure (sessions de prospection) et événements « toute la journée ». */}
            <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `56px repeat(${cols}, minmax(0, 1fr))` }}>
              <div className="flex items-end justify-end border-r border-slate-100 px-1.5 pb-1.5 text-[10px] font-medium uppercase text-slate-400">
                Jour
              </div>
              {visibleDays.map((d) => {
                const dayAll = p.allDay.filter((x) => x.dayKey === d.key);
                const isOver = hover?.dayKey === d.key && hover.min === null;
                return (
                  <div
                    key={d.key}
                    data-drop-day={d.key}
                    className={`flex min-w-0 flex-col gap-1 border-r border-slate-100 p-1.5 last:border-r-0 ${isOver && drag ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : ""}`}
                  >
                    <Link href={`${p.nav.dayBase}&date=${d.key}`} className="flex items-center gap-1.5 self-start rounded-lg px-1 py-0.5 hover:bg-slate-50" title="Voir la journée">
                      <span className={`text-[11px] font-semibold uppercase tracking-wide ${d.isToday ? "text-blue-900" : "text-slate-500"}`}>{p.view === "day" ? d.weekday : d.short}</span>
                      <span className={`flex h-8 min-w-8 items-center justify-center rounded-full px-1 text-lg font-semibold ${d.isToday ? "bg-brand text-on-brand" : "text-slate-800"}`}>{d.dayNum}</span>
                    </Link>
                    {dayAll.map((x) => allDayChip(x))}
                    {d.sessions.map((s) => sessionPill(d, s, false))}
                  </div>
                );
              })}
            </div>

            {/* Grille horaire. */}
            <div ref={scroller} className="relative max-h-[68vh] overflow-y-auto">
              <div className="grid" style={{ gridTemplateColumns: `56px repeat(${cols}, minmax(0, 1fr))`, height: gridH }}>
                <div className="relative border-r border-slate-100">
                  {hours.map((h) => (
                    <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-slate-400" style={{ top: (h - p.fromHour) * HOUR_PX }}>
                      {h === p.fromHour ? "" : `${String(h).padStart(2, "0")}:00`}
                    </span>
                  ))}
                  {nowMin !== null && todayKey && visibleDays.some((d) => d.key === todayKey) && nowMin >= p.fromHour * 60 && nowMin < p.toHour * 60 && (
                    <span className="absolute right-1 z-20 -translate-y-1/2 rounded bg-red-500 px-1 text-[10px] font-bold tabular-nums text-white" style={{ top: ((nowMin - p.fromHour * 60) / 60) * HOUR_PX }}>
                      {hhmm(nowMin)}
                    </span>
                  )}
                </div>
                {visibleDays.map((d) => {
                  const dayEvents = layoutColumns(events.filter((e) => e.dayKey === d.key && e.status !== "CANCELLED"));
                  const dayBlocks = p.blocks.filter((b) => b.dayKey === d.key);
                  const ghost = hover && hover.dayKey === d.key && hover.min !== null && drag?.kind === "event" ? hover.min : null;
                  const top = (m: number) => ((m - p.fromHour * 60) / 60) * HOUR_PX;
                  return (
                    <div
                      key={d.key}
                      data-drop-day={d.key}
                      data-grid="1"
                      className={`group/col relative border-r border-slate-100 last:border-r-0 ${d.isToday ? "bg-blue-50/30" : ""} ${hover?.dayKey === d.key && drag?.kind === "session" ? "bg-blue-50" : ""} ${p.canEdit ? "cursor-cell" : ""}`}
                      onClick={(e) => {
                        if (suppressClick.current || !p.canEdit || e.target !== e.currentTarget) return;
                        setCreate({ dayKey: d.key, time: hhmm(minuteAt(e, e.currentTarget)) });
                      }}
                      onPointerDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        const m = minuteAt(e, e.currentTarget);
                        beginStretch({ kind: "select", dayKey: d.key, startMin: m, endMin: m + SNAP }, e.currentTarget)(e);
                      }}
                    >
                      {stretch?.kind === "select" && stretch.dayKey === d.key && (
                        <div className="pointer-events-none absolute inset-x-1 z-30 rounded-md bg-blue-600/85 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-lg" style={{ top: top(stretch.startMin), height: Math.max(14, top(stretch.endMin) - top(stretch.startMin)) }}>
                          (Sans titre) {hhmm(stretch.startMin)} – {hhmm(stretch.endMin)}
                        </div>
                      )}
                      {hours.map((h) => (
                        <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-slate-100" style={{ top: (h - p.fromHour) * HOUR_PX }}>
                          <div className="absolute inset-x-0 border-t border-dashed border-slate-50" style={{ top: HOUR_PX / 2 }} />
                        </div>
                      ))}

                      {dayBlocks.map((b, i) => {
                        const st = BLOCK_TONE[b.channel];
                        return (
                          <div
                            key={`b${i}`}
                            className={`absolute inset-x-1 flex items-start justify-between gap-1 overflow-hidden rounded-lg border border-dashed px-2 py-1 text-[11px] ${st.cls}`}
                            style={{ top: top(b.startMin) + 1, height: Math.max(20, top(b.endMin) - top(b.startMin) - 2) }}
                          >
                            <span className="min-w-0 truncate">
                              <span className="font-semibold">{st.label}</span> · {b.count} · conseillé
                            </span>
                            <Link href={`/prospecter?canal=${b.channel}`} className={`shrink-0 rounded px-1.5 py-0.5 font-semibold text-white ${st.btn}`}>
                              Démarrer
                            </Link>
                          </div>
                        );
                      })}

                      {dayEvents.map((e) => {
                        const tone = toneOf(e);
                        const resizing = stretch?.kind === "resize" && stretch.id === e.id ? stretch : null;
                        const h = Math.max(18, top(resizing?.endMin ?? e.endMin) - top(e.startMin) - 2);
                        const tiny = h < 34;
                        const draggable = p.canEdit && e.source === "crm" && e.status === "PLANNED";
                        const dragging = drag?.kind === "event" && drag.id === e.id;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            onPointerDown={
                              draggable
                                ? (ev) =>
                                    beginDrag({
                                      kind: "event",
                                      id: e.id,
                                      durMin: e.endMin - e.startMin,
                                      grabMin: Math.max(0, ((ev.clientY - ev.currentTarget.getBoundingClientRect().top) / HOUR_PX) * 60),
                                      label: e.title,
                                      dot: tone.dot,
                                      fromDay: e.dayKey,
                                      fromMin: e.startMin,
                                    })(ev)
                                : undefined
                            }
                            onClick={clicked(() => {
                              setOpenEdit(false);
                              setOpenId(e.id);
                            })}
                            onDoubleClick={() => {
                              setOpenEdit(true);
                              setOpenId(e.id);
                            }}
                            title={`${e.time}–${e.endTime} · ${e.typeLabel} · ${e.title}${e.ownerName ? ` · ${e.ownerName}` : ""}`}
                            className={`absolute z-10 flex flex-col overflow-hidden rounded-md border-l-[3px] px-1.5 text-left shadow-sm ring-1 ring-black/5 transition-[box-shadow,transform,opacity] hover:z-20 hover:shadow-md ${tone.card} ${e.status === "DONE" ? "opacity-55" : ""} ${dragging ? "opacity-40" : ""} ${draggable ? "cursor-grab select-none active:cursor-grabbing" : "cursor-pointer"} ${e.kind === "external" ? "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(148,163,184,.12)_6px,rgba(148,163,184,.12)_12px)]" : ""} ${tiny ? "justify-center py-0" : "py-1"}`}
                            style={{
                              top: top(e.startMin) + 1,
                              height: h,
                              left: `calc(${(e.col / e.cols) * 100}% + 2px)`,
                              width: `calc(${100 / e.cols}% - 4px)`,
                            }}
                          >
                            <span className={`flex items-center gap-1 text-[11px] leading-tight ${e.status === "DONE" ? "line-through" : ""}`}>
                              <span className="shrink-0 font-semibold tabular-nums opacity-80">{e.time}</span>
                              <span className="truncate font-semibold">{e.title}</span>
                              {e.meetUrl && (
                                <span aria-label="Avec Google Meet" title="Avec Google Meet" className="shrink-0">
                                  🎥
                                </span>
                              )}
                              {ownerDot(e)}
                            </span>
                            {!tiny && (
                              <span className="truncate text-[11px] leading-tight opacity-75">
                                {resizing ? `${e.time} – ${hhmm(resizing.endMin)}` : `${e.status === "DONE" ? "✓ " : ""}${e.typeLabel}${e.contact ? ` · ${e.contact}` : ""}`}
                              </span>
                            )}
                            {draggable && (
                              <span
                                aria-hidden
                                title="Tirer pour changer la durée"
                                onPointerDown={(ev) => beginStretch({ kind: "resize", id: e.id, dayKey: e.dayKey, startMin: e.startMin, endMin: e.endMin }, ev.currentTarget.closest("[data-grid]") as HTMLElement)(ev)}
                                className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
                              />
                            )}
                          </button>
                        );
                      })}

                      {ghost !== null && drag?.kind === "event" && (
                        <div className="pointer-events-none absolute inset-x-1 z-30 rounded-md border-2 border-dashed border-blue-500 bg-blue-100/70 px-1.5 py-0.5 text-[11px] font-bold text-blue-900 shadow-lg" style={{ top: top(ghost), height: Math.max(18, (drag.durMin / 60) * HOUR_PX) }}>
                          {hhmm(ghost)} – {hhmm(ghost + drag.durMin)}
                        </div>
                      )}

                      {nowMin !== null && d.key === todayKey && nowMin >= p.fromHour * 60 && nowMin < p.toHour * 60 && (
                        <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: top(nowMin) }}>
                          <span className="-ml-1 h-2.5 w-2.5 rounded-full bg-red-500 shadow" />
                          <span className="h-0.5 flex-1 bg-red-500" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      <p className="text-xs text-slate-400">
        {p.canEdit ? "Clique ou balaie un créneau pour créer · glisse un événement pour le déplacer, tire son bord bas pour changer sa durée (Échap annule) · " : ""}
        Raccourcis : ← → naviguer · T aujourd&apos;hui · J/S/M/P vue · W week-ends{p.canEdit ? " · C créer" : ""}
      </p>

      {drag && cursor && (
        <div className="pointer-events-none fixed z-[70] flex max-w-[260px] items-center gap-1.5 rounded-full bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-xl" style={{ left: cursor.x + 14, top: cursor.y + 14 }}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${drag.dot}`} />
          <span className="truncate">{drag.label}</span>
          {hover && (
            <span className="shrink-0 text-sky-300">
              → {format(new Date(`${hover.dayKey}T12:00`), "EEE d", { locale: fr })}
              {hover.min !== null ? ` · ${hhmm(hover.min)}` : ""}
            </span>
          )}
        </div>
      )}

      {opened && <EventDrawer key={`${opened.id}:${openEdit}`} event={opened} canEdit={p.canEdit} meId={p.meId ?? null} people={p.people} startEditing={openEdit} onClose={closeDrawer} onToast={toast} onMoved={(id, dayKey, startMin) => moveEvent(id, dayKey, startMin)} />}
      {create && <QuickCreate key={`${create.dayKey}${create.time}${create.duration ?? ""}`} dayKey={create.dayKey} time={create.time} duration={create.duration} users={p.people} defaultOwnerId={p.defaultOwnerId} onClose={closeCreate} onCreated={(t) => toast(`✓ ${t}`)} />}

      {toasts.length > 0 && (
        // Confirmations discrètes en haut à gauche, sous la barre du haut.
        <div className="fixed top-[calc(var(--header-h,4rem)+0.5rem)] left-4 z-[60] flex flex-col items-start gap-1.5" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="flex items-center gap-2 rounded-md bg-slate-800/90 px-3 py-1.5 text-xs text-white shadow-sm">
              <span>{t.text}</span>
              {t.undo && (
                <button
                  type="button"
                  onClick={() => {
                    t.undo?.();
                    setToasts((x) => x.filter((y) => y.id !== t.id));
                  }}
                  className="font-semibold text-sky-300 hover:text-sky-200"
                >
                  Annuler
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
    </div>
  );
}
