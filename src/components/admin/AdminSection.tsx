import { prisma } from "@/lib/prisma";
import { createAdminTask, updatePnlUrl } from "@/app/actions";
import { getPnlUrl } from "@/lib/settings";
import { VoletBadge } from "@/components/VoletBadge";
import { AdminTaskBoard } from "@/components/AdminTaskBoard";
import { adminTaskCategoryLabels, adminTaskCategoryOrder } from "@/lib/labels";
import type { AdminTaskCategory } from "@/generated/prisma";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";
const formInput = "rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm w-full";

/** Contenu « Admin » (tâches par catégorie, Compta & Finance) : un onglet de Gestion, et la page /admin pour un profil restreint. */
export async function AdminSection({ showTitle = false }: { showTitle?: boolean }) {
  const [tasks, users, pnlUrl] = await Promise.all([
    prisma.adminTask.findMany({ orderBy: { createdAt: "desc" }, include: { owner: { select: { displayName: true } } } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    getPnlUrl(),
  ]);

  const userOptions = users.map((u) => ({ id: u.id, displayName: u.displayName }));

  return (
    <div className="flex flex-col gap-8">
      {showTitle && (
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <VoletBadge volet="ADMIN" />
        </div>
      )}

      {adminTaskCategoryOrder.map((category) => (
        <AdminCategorySection
          key={category}
          category={category}
          tasks={tasks.filter((t) => t.category === category)}
          users={userOptions}
        />
      ))}

      <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3">
        <h2 className="font-medium text-lg">Compta &amp; Finance</h2>
        {pnlUrl && (
          <a href={pnlUrl} target="_blank" rel="noopener noreferrer" className="self-start text-sm rounded-md bg-brand text-on-brand px-4 py-2 hover:bg-brand-strong">
            Ouvrir le P&amp;L →
          </a>
        )}
        <form action={updatePnlUrl} className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[240px]">
            <span className="font-medium text-slate-700">URL du P&amp;L</span>
            <input name="pnlUrl" type="url" defaultValue={pnlUrl ?? ""} placeholder="https://…" className={input} />
          </label>
          <button className="rounded-md bg-brand text-on-brand text-sm px-4 py-2 h-[38px] hover:bg-brand-strong">Enregistrer</button>
        </form>
      </section>
    </div>
  );
}

type TaskWithOwner = {
  id: string;
  title: string;
  description: string | null;
  link: string | null;
  status: "BACKLOG" | "IN_PROGRESS" | "DONE";
  priority: "NORMAL" | "IMPORTANT" | "URGENT";
  ownerId: string | null;
  owner: { displayName: string } | null;
};

function AdminCategorySection({
  category,
  tasks,
  users,
}: {
  category: AdminTaskCategory;
  tasks: TaskWithOwner[];
  users: { id: string; displayName: string }[];
}) {
  const boardTasks = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    link: t.link,
    status: t.status,
    priority: t.priority,
    ownerId: t.ownerId,
    ownerName: t.owner?.displayName ?? null,
  }));

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
      <h2 className="font-medium text-lg">{adminTaskCategoryLabels[category]}</h2>

      <AdminTaskBoard
        tasks={boardTasks}
        users={users}
        linkPlaceholder={category === "DOCS" ? "Lien vers le document (optionnel)" : "Lien (optionnel)"}
      />

      <form action={createAdminTask} className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2">
        <input type="hidden" name="category" value={category} />
        <h3 className="text-slate-900 font-semibold mb-1">Ajouter une tâche {adminTaskCategoryLabels[category]}</h3>
        <input name="title" required placeholder="Titre" className={formInput} />
        <textarea name="description" rows={2} placeholder="Description (optionnel)" className={formInput} />
        <div className="flex flex-wrap gap-2 items-end">
          <input
            name="link"
            type="url"
            placeholder={category === "DOCS" ? "Lien vers le document (optionnel)" : "Lien (optionnel)"}
            className={`${formInput} flex-1 min-w-[220px]`}
          />
          {users.length > 0 && (
            <select name="ownerId" defaultValue="" className={formInput}>
              <option value="">Sans responsable</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.displayName}</option>
              ))}
            </select>
          )}
          <button className="rounded-md bg-brand text-on-brand font-semibold text-sm px-4 py-2 hover:bg-brand-strong">Ajouter</button>
        </div>
      </form>
    </section>
  );
}
