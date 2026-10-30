"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useUrlParam } from "@/lib/useUrlParam";
import { format } from "date-fns";
import {
  updateProductTaskStatus,
  updateProductTask,
  deleteProductTask,
  deleteProductTaskAttachment,
  uploadProductTaskAttachment,
  addProductTaskLink,
  addProductTaskChecklistItem,
  toggleProductTaskChecklistItem,
  deleteProductTaskChecklistItem,
} from "@/app/actions";
import {
  productTaskStatusLabels,
  productTaskStatusOrder,
  taskBoardStatusColors,
  taskPriorityLabels,
  taskPriorityOrder,
  taskPriorityColors,
  productTaskCategoryLabels,
  productTaskCategoryOrder,
  productTaskCategoryColors,
} from "@/lib/labels";
import { AttachmentUploadForm } from "@/components/AttachmentUploadForm";
import type { ProductTaskStatus, ProductTaskCategory, TaskPriority } from "@/generated/prisma";

type ChecklistItem = { id: string; text: string; done: boolean };
type Attachment = { id: string; url: string | null; name: string; contentType: string | null; content: string | null };
type Task = {
  id: string;
  title: string;
  description: string | null;
  status: ProductTaskStatus;
  priority: TaskPriority;
  category: ProductTaskCategory | null;
  dueDate: string | null;
  assigneeIds: string[];
  assigneeNames: string[];
  attachments: Attachment[];
  checklist: ChecklistItem[];
};

const formInput = "border border-black/15 rounded-md px-3 py-2 text-sm";

function FilterChip({
  active,
  onClick,
  activeClassName,
  children,
}: {
  active: boolean;
  onClick: () => void;
  activeClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
        active ? `border-transparent shadow-sm ${activeClassName ?? "bg-slate-800 text-white"}` : "border-black/15 text-slate-600 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

function TaskBadges({ task }: { task: Task }) {
  return (
    <div className="flex items-center gap-1 flex-wrap shrink-0">
      {task.category && (
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${productTaskCategoryColors[task.category].bg} ${productTaskCategoryColors[task.category].text}`}>
          {productTaskCategoryLabels[task.category]}
        </span>
      )}
      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${taskPriorityColors[task.priority].bg} ${taskPriorityColors[task.priority].text}`}>
        {taskPriorityLabels[task.priority]}
      </span>
    </div>
  );
}

export function ProductTaskBoard({
  tasks,
  users,
  storageConfigured,
}: {
  tasks: Task[];
  users: { id: string; displayName: string }[];
  storageConfigured: boolean;
}) {
  // Vue et filtres gardés dans l'adresse : le retour arrière les retrouve.
  const [viewParam, setViewParam] = useUrlParam("vue");
  const view: "kanban" | "table" = viewParam === "table" ? "table" : "kanban";
  const setView = (v: "kanban" | "table") => setViewParam(v === "kanban" ? null : v);
  const [dragOver, setDragOver] = useState<ProductTaskStatus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [items, moveItem] = useOptimistic(tasks, (state, move: { id: string; status: ProductTaskStatus }) =>
    state.map((t) => (t.id === move.id ? { ...t, status: move.status } : t))
  );

  const [qParam, setQParam] = useUrlParam("q");
  const q = qParam ?? "";
  const setQ = (v: string) => setQParam(v);
  const [priorityParam, setPriorityFilter] = useUrlParam("priorite");
  const priorityFilter = (priorityParam ?? "") as TaskPriority | "";
  const [statusParam, setStatusFilter] = useUrlParam("statut");
  const statusFilter = (statusParam ?? "") as ProductTaskStatus | "";
  const [assigneeParam, setAssigneeFilter] = useUrlParam("pour");
  const assigneeFilter = assigneeParam ?? "";

  const filtered = items.filter((t) => {
    if (priorityFilter && t.priority !== priorityFilter) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (assigneeFilter && !t.assigneeIds.includes(assigneeFilter)) return false;
    const needle = q.trim().toLowerCase();
    if (needle && !t.title.toLowerCase().includes(needle) && !(t.description ?? "").toLowerCase().includes(needle)) return false;
    return true;
  });

  function drop(status: ProductTaskStatus, id: string) {
    setDragOver(null);
    const current = items.find((t) => t.id === id);
    if (!current || current.status === status) return;
    startTransition(async () => {
      moveItem({ id, status });
      await updateProductTaskStatus(id, status);
    });
  }

  const selected = items.find((t) => t.id === selectedId) ?? null;
  const hasFilters = Boolean(priorityFilter || statusFilter || assigneeFilter || q.trim());

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher une tâche…"
            className={`${formInput} flex-1 min-w-[220px]`}
          />
          <div className="flex items-center gap-1 rounded-md border border-black/15 bg-white p-1">
            <button
              type="button"
              onClick={() => setView("kanban")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${view === "kanban" ? "bg-brand text-on-brand" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setView("table")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${view === "table" ? "bg-brand text-on-brand" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Tableau
            </button>
          </div>
        </div>

        <div className="flex gap-4 items-start">
          <aside className="w-56 shrink-0 rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-500">Priorité</span>
              <div className="flex flex-wrap gap-1.5">
                <FilterChip active={!priorityFilter} onClick={() => setPriorityFilter("")}>Toutes</FilterChip>
                {taskPriorityOrder.map((p) => (
                  <FilterChip
                    key={p}
                    active={priorityFilter === p}
                    onClick={() => setPriorityFilter(p)}
                    activeClassName={`${taskPriorityColors[p].bg} ${taskPriorityColors[p].text}`}
                  >
                    {taskPriorityLabels[p]}
                  </FilterChip>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-500">Statut</span>
              <div className="flex flex-wrap gap-1.5">
                <FilterChip active={!statusFilter} onClick={() => setStatusFilter("")}>Tous</FilterChip>
                {productTaskStatusOrder.map((s) => (
                  <FilterChip key={s} active={statusFilter === s} onClick={() => setStatusFilter(s)}>
                    {productTaskStatusLabels[s]}
                  </FilterChip>
                ))}
              </div>
            </div>

            {users.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-500">Assigné</span>
                <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className={formInput}>
                  <option value="">Tous</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName}</option>
                  ))}
                </select>
              </div>
            )}

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setPriorityFilter("");
                  setStatusFilter("");
                  setAssigneeFilter("");
                }}
                className="text-xs text-slate-500 underline text-left"
              >
                Réinitialiser les filtres
              </button>
            )}
          </aside>

          <div className="flex-1 min-w-0">
            {view === "kanban" ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {productTaskStatusOrder.map((status) => {
                  const colors = taskBoardStatusColors[status];
                  const columnItems = filtered.filter((t) => t.status === status);
                  return (
                    <div
                      key={status}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(status);
                      }}
                      onDragLeave={() => setDragOver((o) => (o === status ? null : o))}
                      onDrop={(e) => drop(status, e.dataTransfer.getData("text/plain"))}
                      className={`rounded-lg border-2 p-3 flex flex-col gap-2 min-h-32 md:min-h-[420px] transition-colors ${
                        dragOver === status ? "bg-blue-50 border-blue-400" : `${colors.bg} ${colors.border}`
                      }`}
                    >
                      <h2 className={`text-lg font-bold px-1 ${colors.title}`}>
                        {productTaskStatusLabels[status]} <span className="text-sm font-medium opacity-70">· {columnItems.length}</span>
                      </h2>
                      {columnItems.map((t) => {
                        const checklistDone = t.checklist.filter((c) => c.done).length;
                        return (
                          <div
                            key={t.id}
                            draggable
                            onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
                            onClick={() => setSelectedId(t.id)}
                            className="rounded-md border border-black/10 bg-white p-3 text-sm flex flex-col gap-1.5 cursor-pointer hover:shadow-sm active:cursor-grabbing"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-medium">{t.title}</span>
                              <TaskBadges task={t} />
                            </div>
                            {t.description && <p className="text-slate-600 line-clamp-2">{t.description}</p>}
                            {t.checklist.length > 0 && (
                              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${Math.round((checklistDone / t.checklist.length) * 100)}%` }}
                                />
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-xs text-slate-500">{t.assigneeNames.join(", ") || "Sans assigné"}</span>
                              {t.dueDate && <span className="text-xs text-slate-500">{format(new Date(t.dueDate), "dd/MM")}</span>}
                            </div>
                            {(t.checklist.length > 0 || t.attachments.length > 0) && (
                              <div className="flex items-center gap-2 text-xs text-slate-400">
                                {t.checklist.length > 0 && <span>{checklistDone}/{t.checklist.length}</span>}
                                {t.attachments.length > 0 && <span>{t.attachments.length} PJ</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {columnItems.length === 0 && <p className="text-xs text-slate-500 px-1">Rien ici.</p>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-black/10 text-left text-xs text-slate-500">
                      <th className="px-3 py-2 font-medium">Titre</th>
                      <th className="px-3 py-2 font-medium">Statut</th>
                      <th className="px-3 py-2 font-medium">Priorité</th>
                      <th className="px-3 py-2 font-medium">Catégorie</th>
                      <th className="px-3 py-2 font-medium">Assigné(s)</th>
                      <th className="px-3 py-2 font-medium">Échéance</th>
                      <th className="px-3 py-2 font-medium">Checklist</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((t) => {
                      const statusColors = taskBoardStatusColors[t.status];
                      const pColors = taskPriorityColors[t.priority];
                      const checklistDone = t.checklist.filter((c) => c.done).length;
                      return (
                        <tr
                          key={t.id}
                          onClick={() => setSelectedId(t.id)}
                          className="border-b border-black/5 last:border-0 hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="px-3 py-2 font-medium">{t.title}</td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusColors.bg} ${statusColors.title}`}>
                              {productTaskStatusLabels[t.status]}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pColors.bg} ${pColors.text}`}>
                              {taskPriorityLabels[t.priority]}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            {t.category ? (
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${productTaskCategoryColors[t.category].bg} ${productTaskCategoryColors[t.category].text}`}>
                                {productTaskCategoryLabels[t.category]}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{t.assigneeNames.join(", ") || "—"}</td>
                          <td className="px-3 py-2 text-slate-600">{t.dueDate ? format(new Date(t.dueDate), "dd/MM/yy") : "—"}</td>
                          <td className="px-3 py-2 text-slate-500 text-xs">
                            {t.checklist.length ? `${checklistDone}/${t.checklist.length}` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-400 text-sm">Aucune tâche.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {selected && (
        <TaskDetail task={selected} users={users} storageConfigured={storageConfigured} onClose={() => setSelectedId(null)} />
      )}
    </>
  );
}

function PasteZone({ taskId }: { taskId: string }) {
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData.items);
    const imageItem = items.find((it) => it.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const fd = new FormData();
        fd.set("file", file, file.name || `image-${Date.now()}.png`);
        await uploadProductTaskAttachment(taskId, fd);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Échec de l'upload");
      }
    });
  }

  function submitText() {
    const value = text.trim();
    if (!value) return;
    setError(null);
    startTransition(async () => {
      try {
        const fd = new FormData();
        fd.set("content", value);
        await addProductTaskLink(taskId, fd);
        setText("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Échec de l'ajout");
      }
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={handlePaste}
        rows={2}
        placeholder="Colle ici une photo, un lien ou un extrait de code (Ctrl+V)…"
        disabled={pending}
        className={`${formInput} font-mono text-xs disabled:opacity-60`}
      />
      <button
        type="button"
        onClick={submitText}
        disabled={pending || !text.trim()}
        className="self-start rounded-md border border-black/15 px-3 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
      >
        Ajouter
      </button>
      {error && <span className="text-[10px] text-red-600">{error}</span>}
    </div>
  );
}

function TaskDetail({
  task,
  users,
  storageConfigured,
  onClose,
}: {
  task: Task;
  users: { id: string; displayName: string }[];
  storageConfigured: boolean;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-lg shadow-xl max-w-lg w-full max-h-[85dvh] overflow-y-auto p-5 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Détail de la tâche</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-900 text-xl leading-none">✕</button>
        </div>

        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              await updateProductTask(task.id, formData);
              onClose();
            })
          }
          className="flex flex-col gap-2"
        >
          <input name="title" required defaultValue={task.title} className={formInput} />
          <textarea name="description" rows={4} defaultValue={task.description ?? ""} placeholder="Description" className={formInput} />
          <div className="flex flex-wrap gap-2">
            <select name="status" defaultValue={task.status} className={`${formInput} flex-1`}>
              {productTaskStatusOrder.map((s) => (
                <option key={s} value={s}>{productTaskStatusLabels[s]}</option>
              ))}
            </select>
            <select name="priority" defaultValue={task.priority} className={`${formInput} flex-1`}>
              {taskPriorityOrder.map((p) => (
                <option key={p} value={p}>{taskPriorityLabels[p]}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <select name="category" defaultValue={task.category ?? ""} className={`${formInput} flex-1`}>
              <option value="">Sans catégorie</option>
              {productTaskCategoryOrder.map((c) => (
                <option key={c} value={c}>{productTaskCategoryLabels[c]}</option>
              ))}
            </select>
            <input type="date" name="dueDate" defaultValue={task.dueDate ? task.dueDate.slice(0, 10) : ""} className={`${formInput} flex-1`} />
          </div>
          {users.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">Assigné(s) — cmd/ctrl-clic pour en choisir plusieurs</span>
              <select name="assigneeIds" multiple defaultValue={task.assigneeIds} className={`${formInput} h-24`}>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </label>
          )}
          <button disabled={pending} className="self-start rounded-md bg-brand text-on-brand text-sm px-4 py-2 hover:bg-brand-strong disabled:opacity-60">
            Enregistrer
          </button>
        </form>

        <div className="flex flex-col gap-1.5 pt-2 border-t border-black/10">
          <span className="text-xs font-medium text-slate-500">Actions à cocher</span>
          {task.checklist.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={c.done}
                onChange={(e) => startTransition(() => toggleProductTaskChecklistItem(c.id, e.target.checked))}
              />
              <span className={c.done ? "line-through text-slate-400" : ""}>{c.text}</span>
              <button
                type="button"
                onClick={() => startTransition(() => deleteProductTaskChecklistItem(c.id))}
                className="ml-auto text-red-600 hover:underline text-xs"
              >
                Supprimer
              </button>
            </label>
          ))}
          <form action={addProductTaskChecklistItem.bind(null, task.id)} className="flex gap-2">
            <input name="text" placeholder="Nouvelle action…" className={`${formInput} flex-1 text-xs py-1`} />
            <button className="rounded-md border border-black/15 px-2 py-1 text-xs hover:bg-slate-50">+</button>
          </form>
        </div>

        {task.attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-black/10">
            {task.attachments.map((a) => (
              <div key={a.id} className="relative group">
                {a.contentType?.startsWith("image/") ? (
                  <a href={a.url ?? "#"} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.url ?? ""} alt={a.name} className="h-16 w-16 object-cover rounded-md border border-black/10" />
                  </a>
                ) : a.content ? (
                  a.contentType === "text/link" ? (
                    <a
                      href={a.content}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-16 w-16 items-center justify-center rounded-md border border-black/10 bg-sky-50 text-[10px] text-center px-1 text-sky-700 hover:bg-sky-100"
                      title={a.content}
                    >
                      {a.name}
                    </a>
                  ) : (
                    <span
                      className="flex h-16 w-16 items-center justify-center rounded-md border border-black/10 bg-slate-50 text-[9px] text-center px-1 text-slate-600 font-mono"
                      title={a.content}
                    >
                      {"</>"} {a.name}
                    </span>
                  )
                ) : (
                  <a
                    href={a.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-16 w-16 items-center justify-center rounded-md border border-black/10 bg-slate-50 text-[10px] text-center px-1 text-slate-600 hover:bg-slate-100"
                    title={a.name}
                  >
                    {a.name.length > 10 ? `${a.name.slice(0, 9)}…` : a.name}
                  </a>
                )}
                <form action={deleteProductTaskAttachment.bind(null, a.id)} className="absolute -top-1.5 -right-1.5">
                  <button className="h-4 w-4 rounded-full bg-red-500 text-white text-[10px] leading-none flex items-center justify-center hover:bg-red-600" title="Supprimer">✕</button>
                </form>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2 pt-2 border-t border-black/10">
          {storageConfigured && <AttachmentUploadForm taskId={task.id} />}
          <PasteZone taskId={task.id} />
        </div>

        <form action={deleteProductTask.bind(null, task.id)} className="pt-2 border-t border-black/10">
          <button className="text-red-600 text-sm hover:underline">Supprimer la tâche</button>
        </form>
      </div>
    </div>
  );
}
