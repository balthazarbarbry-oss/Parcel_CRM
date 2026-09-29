import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { createProductTask } from "@/app/actions";
import { ProductTaskBoard } from "@/components/ProductTaskBoard";
import { isStorageConfigured } from "@/lib/supabaseStorage";

export const dynamic = "force-dynamic";

const darkFormInput = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm w-full";

export default async function ProduitsPage() {
  const [tasks, users] = await Promise.all([
    prisma.productTask.findMany({
      orderBy: { createdAt: "desc" },
      include: { owner: { select: { displayName: true } }, attachments: { orderBy: { createdAt: "asc" } } },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  const boardTasks = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    ownerId: t.ownerId,
    ownerName: t.owner?.displayName ?? null,
    attachments: t.attachments.map((a) => ({ id: a.id, url: a.url, name: a.name, contentType: a.contentType })),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Produits</h1>
        <Link href="/gestion?gv=TECH#objectifs" className="text-sm text-slate-600 hover:text-slate-900 underline">
          Objectifs Tech →
        </Link>
      </div>

      <ProductTaskBoard
        tasks={boardTasks}
        users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
        storageConfigured={isStorageConfigured()}
      />

      <form action={createProductTask} className="rounded-lg bg-blue-950 p-5 flex flex-col gap-2">
        <h2 className="text-white font-semibold mb-1">Ajouter une tâche</h2>
        <input name="title" required placeholder="Titre de la tâche" className={darkFormInput} />
        <textarea name="description" rows={3} placeholder="Description (optionnel)" className={darkFormInput} />
        {users.length > 0 && (
          <select name="ownerId" defaultValue="" className={`${darkFormInput} self-start`}>
            <option value="">Sans responsable</option>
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
