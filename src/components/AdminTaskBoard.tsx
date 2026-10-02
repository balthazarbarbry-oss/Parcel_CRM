"use client";

import { useOptimistic, useState, useTransition } from "react";
import { updateAdminTaskStatus, updateAdminTask, deleteAdminTask } from "@/app/actions";
import {
  adminTaskStatusLabels,
  adminTaskStatusOrder,
  taskBoardStatusColors,
  taskPriorityLabels,
  taskPriorityOrder,
  taskPriorityColors,
} from "@/lib/labels";
import type { AdminTaskStatus, TaskPriority } from "@/generated/prisma";

type Task = {
  id: string;
  title: string;
  description: string | null;
  link: string | null;
  status: AdminTaskStatus;
  priority: TaskPriority;
  ownerId: string | null;
  ownerName: string | null;
};

const formInput = "border border-slate-300 rounded-md px-3 py-2 text-sm";

export function AdminTaskBoard({
  tasks,
  users,
  linkPlaceholder,
}: {
  tasks: Task[];
  users: { id: string; displayName: string }[];
  linkPlaceholder: string;
}) {
  const [dragOver, setDragOver] = useState<AdminTaskStatus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [items, moveItem] = useOptimistic(tasks, (state, move: { id: string; status: AdminTaskStatus }) =>
    state.map((t) => (t.id === move.id ? { ...t, status: move.status } : t))
  );

  function drop(status: AdminTaskStatus, id: string) {
    setDragOver(null);
    const current = items.find((t) => t.id === id);
    if (!current || current.status === status) return;
    startTransition(async () => {
      moveItem({ id, status });
      await updateAdminTaskStatus(id, status);
    });
  }

  const selected = items.find((t) => t.id === selectedId) ?? null;

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {adminTaskStatusOrder.map((status) => {
          const colors = taskBoardStatusColors[status];
          const columnItems = items.filter((t) => t.status === status);
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(status);
              }}
              onDragLeave={() => setDragOver((o) => (o === status ? null : o))}
              onDrop={(e) => drop(status, e.dataTransfer.getData("text/plain"))}
              className={`rounded-xl border p-3 flex flex-col gap-2 min-h-[180px] transition-colors ${
                dragOver === status ? "bg-blue-50 border-blue-400" : `${colors.bg} ${colors.border}`
              }`}
            >
              <h3 className={`text-base font-bold px-1 ${colors.title}`}>
                {adminTaskStatusLabels[status]} <span className="text-sm font-medium opacity-70">· {columnItems.length}</span>
              </h3>
              {columnItems.map((t) => {
                const pColors = taskPriorityColors[t.priority];
                return (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
                    onClick={() => setSelectedId(t.id)}
                    className="rounded-md border border-slate-200 bg-white p-3 text-sm flex flex-col gap-1.5 cursor-pointer hover:shadow-sm active:cursor-grabbing"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{t.title}</span>
                      {t.priority !== "NORMAL" && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${pColors.bg} ${pColors.text}`}>
                          {taskPriorityLabels[t.priority]}
                        </span>
                      )}
                    </div>
                    {t.description && <p className="text-slate-600 line-clamp-2">{t.description}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500">{t.ownerName ?? "Sans responsable"}</span>
                      {t.link && <span className="text-xs text-slate-400">🔗</span>}
                    </div>
                  </div>
                );
              })}
              {columnItems.length === 0 && <p className="text-xs text-slate-500 px-1">Rien ici.</p>}
            </div>
          );
        })}
      </div>

      {selected && (
        <TaskDetail task={selected} users={users} linkPlaceholder={linkPlaceholder} onClose={() => setSelectedId(null)} />
      )}
    </>
  );
}

function TaskDetail({
  task,
  users,
  linkPlaceholder,
  onClose,
}: {
  task: Task;
  users: { id: string; displayName: string }[];
  linkPlaceholder: string;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4" onClick={onClose}>
      <div
        className="bg-white rounded-lg shadow-xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Détail de la tâche</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-900 text-xl leading-none">✕</button>
        </div>

        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              await updateAdminTask(task.id, formData);
              onClose();
            })
          }
          className="flex flex-col gap-2"
        >
          <input name="title" required defaultValue={task.title} className={formInput} />
          <textarea name="description" rows={4} defaultValue={task.description ?? ""} placeholder="Description" className={formInput} />
          <input name="link" type="url" defaultValue={task.link ?? ""} placeholder={linkPlaceholder} className={formInput} />
          <div className="flex flex-wrap gap-2">
            <select name="ownerId" defaultValue={task.ownerId ?? ""} className={`${formInput} flex-1`}>
              <option value="">Sans responsable</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.displayName}</option>
              ))}
            </select>
            <select name="priority" defaultValue={task.priority} className={`${formInput} flex-1`}>
              {taskPriorityOrder.map((p) => (
                <option key={p} value={p}>{taskPriorityLabels[p]}</option>
              ))}
            </select>
          </div>
          <button disabled={pending} className="self-start rounded-lg bg-blue-950 text-white shadow-sm text-sm px-4 py-2 hover:bg-blue-900 disabled:opacity-60">
            Enregistrer
          </button>
        </form>

        {task.link && (
          <a href={task.link} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline text-sm break-all">
            Ouvrir le lien →
          </a>
        )}

        <form action={deleteAdminTask.bind(null, task.id)} className="pt-2 border-t border-slate-200">
          <button className="text-red-600 text-sm hover:underline">Supprimer la tâche</button>
        </form>
      </div>
    </div>
  );
}
