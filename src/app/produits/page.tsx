import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { createProductTask, createProductObjective } from "@/app/actions";
import { ProductTaskBoard } from "@/components/ProductTaskBoard";
import { ObjectiveList } from "@/components/ObjectiveList";
import { VoletBadge } from "@/components/VoletBadge";
import { isStorageConfigured } from "@/lib/supabaseStorage";
import { taskPriorityLabels, taskPriorityOrder, productTaskCategoryLabels, productTaskCategoryOrder } from "@/lib/labels";

export const dynamic = "force-dynamic";

const input = "border border-slate-300 rounded-md px-3 py-2 text-sm";
const darkFormInput = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm w-full";

export default async function ProduitsPage() {
  const [tasks, users, objectives] = await Promise.all([
    prisma.productTask.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        assignees: { select: { id: true, displayName: true } },
        attachments: { orderBy: { createdAt: "asc" } },
        checklist: { orderBy: { order: "asc" } },
      },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.productObjective.findMany({ where: { volet: "TECH" }, orderBy: { createdAt: "desc" } }),
  ]);

  const objectiveRows = objectives.map((o) => ({
    id: o.id,
    name: o.name,
    description: o.description,
    priority: o.priority,
    dueDate: o.dueDate ? o.dueDate.toISOString() : null,
    done: o.done,
  }));

  const boardTasks = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    category: t.category,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    assigneeIds: t.assignees.map((u) => u.id),
    assigneeNames: t.assignees.map((u) => u.displayName),
    attachments: t.attachments.map((a) => ({
      id: a.id,
      url: a.url,
      name: a.name,
      contentType: a.contentType,
      content: a.content,
    })),
    checklist: t.checklist.map((c) => ({ id: c.id, text: c.text, done: c.done })),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Produits</h1>
          <VoletBadge volet="TECH" />
        </div>
        <Link href="/gestion?gv=TECH#objectifs" className="text-sm text-slate-600 hover:text-slate-900 underline">
          Objectifs Tech →
        </Link>
      </div>

      <ProductTaskBoard
        tasks={boardTasks}
        users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
        storageConfigured={isStorageConfigured()}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Objectifs</h2>
        <ObjectiveList objectives={objectiveRows} users={users.map((u) => ({ id: u.id, displayName: u.displayName }))} />
        <form action={createProductObjective} className="rounded-2xl border border-slate-200/80 bg-white shadow-sm p-4 flex flex-wrap gap-2 items-end">
          <input type="hidden" name="volet" value="TECH" />
          <input name="name" required placeholder="Nom de l'objectif" className={`${input} flex-1 min-w-[200px]`} />
          <input name="description" placeholder="Descriptif (optionnel)" className={`${input} flex-1 min-w-[220px]`} />
          <select name="priority" defaultValue="NORMAL" className={input}>
            {taskPriorityOrder.map((p) => (
              <option key={p} value={p}>{taskPriorityLabels[p]}</option>
            ))}
          </select>
          <input type="date" name="dueDate" className={input} />
          <button className="rounded-lg bg-blue-950 text-white shadow-sm text-sm px-4 py-2 hover:bg-blue-900">Ajouter</button>
        </form>
      </section>

      <form action={createProductTask} className="rounded-lg bg-blue-950 p-5 flex flex-col gap-2">
        <h2 className="text-white font-semibold mb-1">Ajouter une tâche</h2>
        <input name="title" required placeholder="Titre de la tâche" className={darkFormInput} />
        <textarea name="description" rows={3} placeholder="Description (optionnel)" className={darkFormInput} />
        <div className="flex flex-wrap gap-2">
          <select name="priority" defaultValue="NORMAL" className={`${darkFormInput} flex-1 min-w-[140px]`}>
            {taskPriorityOrder.map((p) => (
              <option key={p} value={p}>{taskPriorityLabels[p]}</option>
            ))}
          </select>
          <select name="category" defaultValue="" className={`${darkFormInput} flex-1 min-w-[140px]`}>
            <option value="">Sans catégorie</option>
            {productTaskCategoryOrder.map((c) => (
              <option key={c} value={c}>{productTaskCategoryLabels[c]}</option>
            ))}
          </select>
          <input type="date" name="dueDate" className={`${darkFormInput} flex-1 min-w-[140px]`} />
        </div>
        {users.length > 0 && (
          <select name="assigneeIds" multiple defaultValue={[]} className={`${darkFormInput} h-24`}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.displayName}</option>
            ))}
          </select>
        )}
        <button className="self-start rounded-md bg-white text-blue-950 font-semibold text-sm px-4 py-2 hover:bg-blue-50">
          Ajouter
        </button>
      </form>
    </div>
  );
}
