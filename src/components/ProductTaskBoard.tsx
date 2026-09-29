"use client";

import { useOptimistic, useState, useTransition } from "react";
import {
  updateProductTaskStatus,
  updateProductTask,
  deleteProductTask,
  deleteProductTaskAttachment,
} from "@/app/actions";
import {
  productTaskStatusLabels,
  productTaskStatusOrder,
  taskBoardStatusColors,
  taskPriorityLabels,
  taskPriorityOrder,
  taskPriorityColors,
} from "@/lib/labels";
import { AttachmentUploadForm } from "@/components/AttachmentUploadForm";
import type { ProductTaskStatus, TaskPriority } from "@/generated/prisma";

type Attachment = { id: string; url: string; name: string; contentType: string | null };
type Task = {
  id: string;
  title: string;
  description: string | null;
  status: ProductTaskStatus;
  priority: TaskPriority;
  ownerId: string | null;
  ownerName: string | null;
  attachments: Attachment[];
};

const formInput = "border border-black/15 rounded-md px-3 py-2 text-sm";

export function ProductTaskBoard({
  tasks,
  users,
  storageConfigured,
}: {
  tasks: Task[];
  users: { id: string; displayName: string }[];
  storageConfigured: boolean;
}) {
  const [dragOver, setDragOver] = useState<ProductTaskStatus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [items, moveItem] = useOptimistic(tasks, (state, move: { id: string; status: ProductTaskStatus }) =>
    state.map((t) => (t.id === move.id ? { ...t, status: move.status } : t))
  );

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

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {productTaskStatusOrder.map((status) => {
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
              className={`rounded-lg border-2 p-3 flex flex-col gap-2 min-h-[420px] transition-colors ${
                dragOver === status ? "bg-blue-50 border-blue-400" : `${colors.bg} ${colors.border}`
              }`}
            >
              <h2 className={`text-lg font-bold px-1 ${colors.title}`}>
                {productTaskStatusLabels[status]} <span className="text-sm font-medium opacity-70">· {columnItems.length}</span>
              </h2>
              {columnItems.map((t) => {
                const pColors = taskPriorityColors[t.priority];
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
                      {t.priority !== "NORMAL" && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${pColors.bg} ${pColors.text}`}>
                          {taskPriorityLabels[t.priority]}
                        </span>
                      )}
                    </div>
                    {t.description && <p className="text-slate-600 line-clamp-2">{t.description}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500">{t.ownerName ?? "Sans responsable"}</span>
                      {t.attachments.length > 0 && <span className="text-xs text-slate-400">📎 {t.attachments.length}</span>}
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
        <TaskDetail task={selected} users={users} storageConfigured={storageConfigured} onClose={() => setSelectedId(null)} />
      )}
    </>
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
              await updateProductTask(task.id, formData);
              onClose();
            })
          }
          className="flex flex-col gap-2"
        >
          <input name="title" required defaultValue={task.title} className={formInput} />
          <textarea name="description" rows={4} defaultValue={task.description ?? ""} placeholder="Description" className={formInput} />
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
          <button disabled={pending} className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 disabled:opacity-60">
            Enregistrer
          </button>
        </form>

        {task.attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-black/10">
            {task.attachments.map((a) => (
              <div key={a.id} className="relative group">
                {a.contentType?.startsWith("image/") ? (
                  <a href={a.url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.url} alt={a.name} className="h-16 w-16 object-cover rounded-md border border-black/10" />
                  </a>
                ) : (
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-16 w-16 items-center justify-center rounded-md border border-black/10 bg-slate-50 text-[10px] text-center px-1 text-slate-600 hover:bg-slate-100"
                    title={a.name}
                  >
                    📄 {a.name.length > 10 ? `${a.name.slice(0, 9)}…` : a.name}
                  </a>
                )}
                <form action={deleteProductTaskAttachment.bind(null, a.id)} className="absolute -top-1.5 -right-1.5">
                  <button className="h-4 w-4 rounded-full bg-red-500 text-white text-[10px] leading-none flex items-center justify-center hover:bg-red-600" title="Supprimer">✕</button>
                </form>
              </div>
            ))}
          </div>
        )}
        {storageConfigured && <AttachmentUploadForm taskId={task.id} />}

        <form action={deleteProductTask.bind(null, task.id)} className="pt-2 border-t border-black/10">
          <button className="text-red-600 text-sm hover:underline">Supprimer la tâche</button>
        </form>
      </div>
    </div>
  );
}
