"use client";

import Link from "next/link";
import { addDays, differenceInCalendarDays, format, nextMonday, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import { ArrowUpRight, CalendarClock, Check, ChevronDown, Flag, NotebookText, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { deleteTodo, moveTodo, saveTodo, setTodoDone } from "@/app/todo-actions";
import { TODO_CATEGORIES, TODO_META, type TodoCategory, type TodoItem } from "@/lib/todos";
import { taskPriorityLabels, taskPriorityOrder } from "@/lib/labels";
import { errorText } from "@/lib/format";
import type { TaskPriority } from "@/generated/prisma";

export type TodoPerson = { id: string; name: string; color: string };

const dayDate = (key: string) => new Date(`${key}T12:00`);
const shiftDay = (key: string, n: number) => format(addDays(dayDate(key), n), "yyyy-MM-dd");
const PRIORITY_RANK: Record<TaskPriority, number> = { URGENT: 0, IMPORTANT: 1, NORMAL: 2 };
// Reportées d'abord (jour le plus ancien), puis à l'heure, puis les plus importantes.
const byUrgency = (a: TodoItem, b: TodoItem) =>
  a.day.localeCompare(b.day) || (a.time ?? "99").localeCompare(b.time ?? "99") || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt.localeCompare(b.createdAt);

function dayLabel(key: string, today: string) {
  const diff = differenceInCalendarDays(dayDate(key), dayDate(today));
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Demain";
  if (diff === -1) return "Hier";
  return format(dayDate(key), diff > 0 && diff < 7 ? "EEEE" : "EEE d MMM", { locale: fr });
}

type Patch = { id: string; doneAt?: string | null; day?: string; removed?: boolean };

/**
 * Ma journée › « À faire » : les tâches du jour (administratif, prospection, produit, autre), à moi ou à toute l'équipe. Une tâche pas faite
 * revient chaque jour suivant, marquée « reportée » ; cochée, elle est faite pour toutes ses personnes. Clic : la fiche complète, modifiable.
 */
export function TodoPanel({ todos, people, meId, today }: { todos: TodoItem[]; people: TodoPerson[]; meId: string; today: string }) {
  const [items, patch] = useOptimistic(todos, (list, p: Patch) => (p.removed ? list.filter((t) => t.id !== p.id) : list.map((t) => (t.id === p.id ? { ...t, ...p } : t))));
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [cat, setCat] = useState<TodoCategory | "ALL">("ALL");
  const [drawer, setDrawer] = useState<{ id: string | null } | null>(null);
  const [showLater, setShowLater] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // Cochée à l'instant : elle reste un moment à sa place, barrée, avant de rejoindre « Faites ».
  const [settling, setSettling] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const scoped = items.filter((t) => scope === "team" || t.assigneeIds.includes(meId));
  const shown = scoped.filter((t) => cat === "ALL" || t.category === cat);
  const now = shown.filter((t) => t.day <= today && (!t.doneAt || settling.includes(t.id))).sort(byUrgency);
  const later = shown.filter((t) => t.day > today && !t.doneAt).sort(byUrgency);
  const done = shown.filter((t) => t.doneAt && !settling.includes(t.id)).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  const openToday = scoped.filter((t) => t.day <= today && !t.doneAt);
  const doneCount = scoped.filter((t) => t.doneAt).length;
  const pct = openToday.length + doneCount ? Math.round((doneCount / (openToday.length + doneCount)) * 100) : 0;

  const run = (p: Patch, action: () => Promise<{ ok: boolean; error?: string }>, fallback: string) =>
    start(async () => {
      patch(p);
      setError(null);
      try {
        const r = await action();
        if (!r.ok) setError(r.error ?? fallback);
      } catch (e) {
        setError(errorText(e, fallback));
      }
    });
  const toggle = (t: TodoItem) => {
    const doneNow = !t.doneAt;
    if (doneNow) {
      setSettling((s) => [...s, t.id]);
      setTimeout(() => setSettling((s) => s.filter((x) => x !== t.id)), 1400);
    }
    run({ id: t.id, doneAt: doneNow ? new Date().toISOString() : null }, () => setTodoDone(t.id, doneNow), "Tâche non enregistrée");
  };
  const postpone = (t: TodoItem) => run({ id: t.id, day: shiftDay(today, 1) }, () => moveTodo(t.id, shiftDay(today, 1)), "Report impossible");

  const counts = Object.fromEntries(TODO_CATEGORIES.map((c) => [c, scoped.filter((t) => t.category === c && t.day <= today && !t.doneAt).length])) as Record<TodoCategory, number>;
  const opened = drawer?.id ? items.find((t) => t.id === drawer.id) : null;
  const rowProps = { people, today, onToggle: toggle, onOpen: (t: TodoItem) => setDrawer({ id: t.id }), onPostpone: postpone };

  return (
    <section className="rounded-xl border border-slate-200 bg-white" data-testid="todo-panel">
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="font-medium">À faire</h2>
          <p className="text-xs text-slate-500">
            {openToday.length ? `${openToday.length} pour aujourd'hui` : doneCount ? "Tout est fait pour aujourd'hui" : "Rien de prévu aujourd'hui"}
            {doneCount > 0 && ` · ${doneCount} faite${doneCount > 1 ? "s" : ""}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div role="group" aria-label="Tâches affichées" className="flex rounded-full bg-slate-100 p-0.5 text-xs font-semibold">
            {(["mine", "team"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scope === s}
                onClick={() => setScope(s)}
                className={`rounded-full px-3 py-1.5 transition-colors ${scope === s ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/5" : "text-slate-500 hover:text-slate-800"}`}
              >
                {s === "mine" ? "Moi" : "Équipe"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDrawer({ id: null })}
            aria-label="Ajouter une tâche"
            title="Ajouter une tâche"
            data-testid="todo-add"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-on-brand shadow-sm transition-transform hover:scale-105 hover:bg-brand-strong active:scale-95"
          >
            <Plus aria-hidden className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Avancement du jour : la braise, comme tout ce qui avance aujourd'hui. */}
      <div className="mx-5 mt-3 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>

      <div className="flex gap-1.5 overflow-x-auto px-5 pb-1 pt-3" role="group" aria-label="Catégorie">
        {(["ALL", ...TODO_CATEGORIES] as const).map((c) => {
          const active = cat === c;
          const n = c === "ALL" ? openToday.length : counts[c];
          return (
            <button
              key={c}
              type="button"
              aria-pressed={active}
              onClick={() => setCat(c)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors ${
                active ? (c === "ALL" ? "bg-slate-900/5 text-slate-900 ring-slate-300" : TODO_META[c].chip) : "text-slate-600 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {c !== "ALL" && <span className={`h-2 w-2 rounded-full ${TODO_META[c].dot}`} />}
              {c === "ALL" ? "Tout" : TODO_META[c].label}
              {n > 0 && <span className="tabular-nums opacity-60">{n}</span>}
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="mx-5 mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {now.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <Check aria-hidden className="h-5 w-5" />
          </span>
          <p className="text-sm font-medium text-slate-700">{done.length ? "Tout est fait. Bien joué !" : "Rien à faire pour aujourd'hui"}</p>
          <button type="button" onClick={() => setDrawer({ id: null })} className="text-sm font-semibold text-blue-800 hover:underline">
            Ajouter une tâche
          </button>
        </div>
      ) : (
        <ul className="flex flex-col px-2 py-1">
          {now.map((t) => (
            <TodoRow key={t.id} t={t} {...rowProps} />
          ))}
        </ul>
      )}

      {later.length > 0 && (
        <Fold open={showLater} onToggle={() => setShowLater(!showLater)} label={`À venir · ${later.length}`}>
          {later.map((t, i) => (
            <div key={t.id}>
              {(i === 0 || later[i - 1].day !== t.day) && <p className="px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 first-letter:uppercase">{dayLabel(t.day, today)}</p>}
              <ul>
                <TodoRow t={t} {...rowProps} />
              </ul>
            </div>
          ))}
        </Fold>
      )}
      {done.length > 0 && (
        <Fold open={showDone} onToggle={() => setShowDone(!showDone)} label={`Faites aujourd'hui · ${done.length}`}>
          <ul>
            {done.map((t) => (
              <TodoRow key={t.id} t={t} {...rowProps} />
            ))}
          </ul>
        </Fold>
      )}
      <div className="h-2" />

      {drawer && (
        <TodoDrawer
          key={drawer.id ?? "new"}
          todo={opened ?? null}
          people={people}
          meId={meId}
          today={today}
          defaultCategory={cat === "ALL" ? "OTHER" : cat}
          onClose={() => setDrawer(null)}
          onToggle={toggle}
          onRemoved={(id) => run({ id, removed: true }, () => deleteTodo(id), "Suppression impossible")}
        />
      )}
    </section>
  );
}

function Fold({ open, onToggle, label, children }: { open: boolean; onToggle: () => void; label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-slate-100 px-2">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
        <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />
        {label}
      </button>
      {open && <div className="pb-1">{children}</div>}
    </div>
  );
}

function Avatars({ ids, people }: { ids: string[]; people: TodoPerson[] }) {
  const who = people.filter((p) => ids.includes(p.id));
  return (
    <span className="flex shrink-0 -space-x-1.5" title={who.map((p) => p.name).join(", ")}>
      {who.slice(0, 3).map((p) => (
        <span key={p.id} className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-[var(--card-fill,white)] ${p.color}`}>
          {p.name.charAt(0).toUpperCase()}
        </span>
      ))}
      {who.length > 3 && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700">+{who.length - 3}</span>}
    </span>
  );
}

function TodoRow({
  t,
  people,
  today,
  onToggle,
  onOpen,
  onPostpone,
}: {
  t: TodoItem;
  people: TodoPerson[];
  today: string;
  onToggle: (t: TodoItem) => void;
  onOpen: (t: TodoItem) => void;
  onPostpone: (t: TodoItem) => void;
}) {
  const meta = TODO_META[t.category];
  const done = !!t.doneAt;
  const late = !done && t.day < today ? differenceInCalendarDays(dayDate(today), dayDate(t.day)) : 0;
  return (
    <li className={`group flex items-start gap-3 rounded-xl px-3 py-2.5 transition-all duration-300 hover:bg-slate-50 ${done ? "opacity-60" : ""}`} data-testid="todo-row">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Rouvrir « ${t.title} »` : `Marquer « ${t.title} » comme faite`}
        onClick={() => onToggle(t)}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2 ring-inset transition-all duration-200 ${
          done ? "scale-110 bg-emerald-500 text-white ring-emerald-500" : `${meta.ring} hover:bg-slate-100`
        }`}
      >
        {done && <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />}
      </button>
      <button type="button" onClick={() => onOpen(t)} className="min-w-0 flex-1 text-left">
        <span className={`block text-sm font-medium leading-snug transition-colors ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>{t.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {t.kind ?? meta.label}
          </span>
          {t.company && <span className="max-w-[12rem] truncate font-medium text-slate-700">{t.company.name}</span>}
          {t.time && <span className="tabular-nums">{t.time}</span>}
          {t.priority !== "NORMAL" && (
            <span className={`inline-flex items-center gap-0.5 font-semibold ${t.priority === "URGENT" ? "text-red-700" : "text-orange-700"}`}>
              <Flag aria-hidden className="h-3 w-3" />
              {taskPriorityLabels[t.priority]}
            </span>
          )}
          {late > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
              <RotateCcw aria-hidden className="h-3 w-3" />
              {late === 1 ? "Reportée d'hier" : `Reportée depuis ${late} j`}
            </span>
          )}
          {t.notes && <NotebookText aria-label="Avec des notes" className="h-3.5 w-3.5 text-slate-400" />}
        </span>
      </button>
      <Avatars ids={t.assigneeIds} people={people} />
      {!done && (
        <button
          type="button"
          onClick={() => onPostpone(t)}
          title="Reporter à demain"
          aria-label={`Reporter « ${t.title} » à demain`}
          className={`-mr-1 rounded-lg p-1 text-slate-400 transition-opacity hover:bg-slate-100 hover:text-slate-700 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 ${t.day > today ? "hidden" : ""}`}
        >
          <CalendarClock aria-hidden className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

type Found = { id: string; name: string; city: string | null };

/** Fiche d'une tâche (création avec « + », ou clic sur une tâche) : tout se modifie sur place ; Entrée dans le titre enregistre. */
function TodoDrawer({
  todo,
  people,
  meId,
  today,
  defaultCategory,
  onClose,
  onToggle,
  onRemoved,
}: {
  todo: TodoItem | null;
  people: TodoPerson[];
  meId: string;
  today: string;
  defaultCategory: TodoCategory;
  onClose: () => void;
  onToggle: (t: TodoItem) => void;
  onRemoved: (id: string) => void;
}) {
  const [title, setTitle] = useState(todo?.title ?? "");
  const [category, setCategory] = useState<TodoCategory>(todo?.category ?? defaultCategory);
  const [kind, setKind] = useState<string | null>(todo?.kind ?? null);
  const [priority, setPriority] = useState<TaskPriority>(todo?.priority ?? "NORMAL");
  const [day, setDay] = useState(todo?.day ?? today);
  const [time, setTime] = useState(todo?.time ?? "");
  const [assignees, setAssignees] = useState<string[]>(todo?.assigneeIds ?? [meId]);
  const [company, setCompany] = useState<Found | null>(todo?.company ? { id: todo.company.id, name: todo.company.name, city: null } : null);
  const [notes, setNotes] = useState(todo?.notes ?? "");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const titleRef = useRef<HTMLInputElement>(null);
  const meta = TODO_META[category];

  useEffect(() => {
    if (!todo) titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.target as HTMLElement)?.tagName !== "TEXTAREA" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [todo, onClose]);

  useEffect(() => {
    if (company || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: Found[]) => setFound(rows.slice(0, 6)))
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, company]);

  function save(e?: React.FormEvent) {
    e?.preventDefault();
    start(async () => {
      setError(null);
      try {
        const r = await saveTodo({ id: todo?.id, title, notes, category, kind, priority, day, time: time || null, companyId: company?.id ?? null, assigneeIds: assignees });
        if (!r.ok) return setError(r.error);
        onClose();
      } catch (err) {
        setError(errorText(err, "Tâche non enregistrée"));
      }
    });
  }

  const monday = format(nextMonday(dayDate(today)), "yyyy-MM-dd");
  const quickDays = [
    { key: today, label: "Aujourd'hui" },
    { key: shiftDay(today, 1), label: "Demain" },
    ...(monday !== shiftDay(today, 1) ? [{ key: monday, label: "Lundi" }] : []),
  ];
  const late = todo && !todo.doneAt && todo.day < today ? differenceInCalendarDays(dayDate(today), dayDate(todo.day)) : 0;
  const pill = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition-colors ${active ? "bg-brand text-on-brand ring-brand" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`;
  const label = "text-[11px] font-semibold uppercase tracking-wide text-slate-400";

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px] animate-[fadeIn_.15s_ease-out]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={todo ? todo.title : "Nouvelle tâche"}
        data-testid="todo-drawer"
        className="fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-white shadow-2xl ring-1 ring-black/10 sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:max-h-[calc(100dvh-2rem)] sm:w-[440px] sm:rounded-2xl animate-[slideUp_.2s_ease-out]"
      >
        <div className={`h-1.5 w-full transition-colors ${meta.dot}`} />
        <form onSubmit={save} className="flex flex-col gap-5 p-5">
          <div className="flex items-start gap-3">
            {todo && (
              <button
                type="button"
                role="checkbox"
                aria-checked={!!todo.doneAt}
                aria-label={todo.doneAt ? "Rouvrir la tâche" : "Marquer comme faite"}
                onClick={() => onToggle(todo)}
                className={`mt-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ring-inset transition-all ${todo.doneAt ? "bg-emerald-500 text-white ring-emerald-500" : `${meta.ring} hover:bg-slate-100`}`}
              >
                {todo.doneAt && <Check aria-hidden className="h-4 w-4" strokeWidth={3} />}
              </button>
            )}
            <input
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Que faut-il faire ?"
              aria-label="Titre de la tâche"
              maxLength={200}
              className={`-mx-1 min-w-0 flex-1 rounded-md border-0 bg-transparent px-1 py-0 text-lg font-semibold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:ring-0 ${todo?.doneAt ? "line-through opacity-60" : ""}`}
            />
            <button type="button" onClick={onClose} aria-label="Fermer" className="-mr-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>

          {todo && (
            <div className="flex flex-col gap-1.5 rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
              {todo.doneAt && (
                <p className="font-semibold text-emerald-700">
                  ✓ Faite{todo.doneBy ? ` par ${todo.doneBy}` : ""} à {format(parseISO(todo.doneAt), "HH:mm")}
                </p>
              )}
              {late > 0 && (
                <p className="font-semibold text-amber-800">
                  Prévue {dayLabel(todo.day, today).toLowerCase()} ({format(dayDate(todo.day), "d MMM", { locale: fr })}), reportée chaque jour depuis {late} jour{late > 1 ? "s" : ""}
                </p>
              )}
              <p>
                Créée{todo.createdBy ? ` par ${todo.createdBy}` : ""} le {format(parseISO(todo.createdAt), "d MMMM 'à' HH:mm", { locale: fr })}
              </p>
              {todo.company && (
                <Link href={`/companies/${todo.company.id}`} className="inline-flex items-center gap-1 font-semibold text-blue-800 hover:underline">
                  Ouvrir la fiche {todo.company.name} · {todo.company.status}
                  <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className={label}>Catégorie</legend>
            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {TODO_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => {
                    setCategory(c);
                    if (kind && !TODO_META[c].kinds.includes(kind)) setKind(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold ring-1 ring-inset transition-colors ${category === c ? TODO_META[c].chip : "text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                >
                  <span className={`h-2 w-2 rounded-full ${TODO_META[c].dot}`} />
                  {TODO_META[c].label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {meta.kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => setKind(kind === k ? null : k)}
                  className={`rounded-full px-2.5 py-1 text-xs ring-1 ring-inset transition-colors ${kind === k ? `${meta.chip} font-semibold` : "text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                >
                  {k}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={label}>Quand</legend>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {quickDays.map((d) => (
                <button key={d.key} type="button" aria-pressed={day === d.key} onClick={() => setDay(d.key)} className={pill(day === d.key)}>
                  {d.label}
                </button>
              ))}
              <input
                type="date"
                value={day}
                min={day < today ? undefined : today}
                onChange={(e) => e.target.value && setDay(e.target.value)}
                aria-label="Autre jour"
                className="rounded-full border-0 bg-white px-3 py-1 text-xs text-slate-700 ring-1 ring-inset ring-slate-200"
              />
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Heure (facultative)" className="rounded-full border-0 bg-white px-3 py-1 text-xs text-slate-700 ring-1 ring-inset ring-slate-200" />
              {time && (
                <button type="button" onClick={() => setTime("")} className="text-xs text-slate-500 hover:text-slate-800">
                  Sans heure
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">Pas faite ce jour-là ? Elle revient le lendemain, jusqu&apos;à ce qu&apos;elle soit cochée.</p>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={label}>Pour</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {people.map((p) => {
                const on = assignees.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAssignees(on ? assignees.filter((x) => x !== p.id) : [...assignees, p.id])}
                    className={`inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-xs font-semibold ring-1 ring-inset transition-colors ${on ? "bg-slate-900/5 text-slate-900 ring-slate-400" : "text-slate-500 ring-slate-200 hover:bg-slate-50"}`}
                  >
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ${on ? p.color : "bg-slate-300"}`}>{p.name.charAt(0).toUpperCase()}</span>
                    {p.id === meId ? `${p.name} (moi)` : p.name}
                    {on && <Check aria-hidden className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>
            {assignees.length > 1 && <p className="text-xs text-slate-500">Une seule tâche pour tous : cochée par l&apos;un, elle est faite pour les autres.</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className={label}>Priorité</legend>
            <div className="mt-2 flex gap-1.5">
              {taskPriorityOrder.map((p) => (
                <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)} className={pill(priority === p)}>
                  {p !== "NORMAL" && <Flag aria-hidden className={`mr-1 inline h-3 w-3 ${priority === p ? "" : p === "URGENT" ? "text-red-600" : "text-orange-600"}`} />}
                  {taskPriorityLabels[p]}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="relative flex flex-col gap-2">
            <span className={label}>Entreprise (facultatif)</span>
            {company ? (
              <span className="inline-flex items-center gap-2 self-start rounded-full bg-slate-100 py-1 pl-3 pr-1 text-sm font-medium text-slate-800">
                {company.name}
                <button type="button" onClick={() => setCompany(null)} aria-label="Retirer l'entreprise" className="rounded-full p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800">
                  <X aria-hidden className="h-3.5 w-3.5" />
                </button>
              </span>
            ) : (
              <>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher une fiche…"
                  aria-label="Rechercher une entreprise"
                  className="rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400"
                />
                {query.trim().length >= 2 && found.length > 0 && (
                  <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl bg-white py-1 text-sm shadow-xl ring-1 ring-black/10">
                    {found.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setCompany(c);
                            setQuery("");
                            setFound([]);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-50"
                        >
                          {c.name}
                          {c.city && <span className="text-slate-500"> · {c.city}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <label className="flex flex-col gap-2">
            <span className={label}>Notes</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && save()}
              rows={3}
              placeholder="Détails, liens, contexte…"
              className="rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400"
            />
          </label>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button type="submit" disabled={pending} className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
              {pending ? "Enregistrement…" : todo ? "Enregistrer" : "Ajouter la tâche"}
            </button>
            {todo && !todo.doneAt && (
              <button
                type="button"
                onClick={() => {
                  onToggle(todo);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
              >
                <Check aria-hidden className="h-4 w-4 text-emerald-600" /> Faite
              </button>
            )}
            {todo &&
              (confirmDelete ? (
                <button
                  type="button"
                  onClick={() => {
                    onRemoved(todo.id);
                    onClose();
                  }}
                  className="ml-auto rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                >
                  Supprimer définitivement
                </button>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">
                  <Trash2 aria-hidden className="h-4 w-4" /> Supprimer
                </button>
              ))}
          </div>
        </form>
      </aside>
    </>
  );
}
