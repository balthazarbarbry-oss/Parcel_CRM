import { prisma } from "@/lib/prisma";
import { createAdminTask, deleteAdminTask, updatePnlUrl } from "@/app/actions";
import { getPnlUrl } from "@/lib/settings";
import { VoletBadge } from "@/components/VoletBadge";
import { AdminTaskStatusSelect } from "@/components/AdminTaskStatusSelect";
import {
  adminTaskCategoryLabels,
  adminTaskCategoryHints,
  adminTaskCategoryOrder,
  adminTaskStatusLabels,
  adminTaskStatusOrder,
} from "@/lib/labels";
import type { AdminTaskCategory } from "@/generated/prisma";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

export default async function AdminPage() {
  const [tasks, users, pnlUrl] = await Promise.all([
    prisma.adminTask.findMany({ orderBy: { createdAt: "desc" }, include: { owner: { select: { displayName: true } } } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    getPnlUrl(),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <VoletBadge volet="ADMIN" />
      </div>

      {adminTaskCategoryOrder.map((category) => (
        <AdminCategorySection
          key={category}
          category={category}
          tasks={tasks.filter((t) => t.category === category)}
          users={users}
        />
      ))}

      <section className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-3">
        <h2 className="font-medium text-lg">Compta &amp; Finance</h2>
        <p className="text-sm text-slate-500">Lien vers le P&amp;L.</p>
        {pnlUrl && (
          <a href={pnlUrl} target="_blank" rel="noopener noreferrer" className="self-start text-sm rounded-md bg-blue-950 text-white px-4 py-2 hover:bg-blue-900">
            Ouvrir le P&amp;L →
          </a>
        )}
        <form action={updatePnlUrl} className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[240px]">
            <span className="font-medium text-slate-700">URL du P&amp;L</span>
            <input name="pnlUrl" type="url" defaultValue={pnlUrl ?? ""} placeholder="https://…" className={input} />
          </label>
          <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 h-[38px] hover:bg-blue-900">Enregistrer</button>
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
  status: (typeof adminTaskStatusOrder)[number];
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
  return (
    <section className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
      <div>
        <h2 className="font-medium text-lg">{adminTaskCategoryLabels[category]}</h2>
        <p className="text-sm text-slate-500">{adminTaskCategoryHints[category]}</p>
      </div>

      <form action={createAdminTask} className="rounded-lg border border-black/10 bg-slate-50 p-4 flex flex-col gap-2">
        <input type="hidden" name="category" value={category} />
        <input name="title" required placeholder="Titre" className={input} />
        <textarea name="description" rows={2} placeholder="Description (optionnel)" className={input} />
        <div className="flex flex-wrap gap-2 items-end">
          <input
            name="link"
            type="url"
            placeholder={category === "DOCS" ? "Lien vers le document (optionnel)" : "Lien (optionnel)"}
            className={`${input} flex-1 min-w-[220px]`}
          />
          {users.length > 0 && (
            <select name="ownerId" defaultValue="" className={input}>
              <option value="">Sans responsable</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.displayName}</option>
              ))}
            </select>
          )}
          <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Ajouter</button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {adminTaskStatusOrder.map((status) => {
          const items = tasks.filter((t) => t.status === status);
          return (
            <div key={status} className="rounded-lg border border-black/10 bg-slate-50 p-3 flex flex-col gap-2 min-h-[160px]">
              <h3 className="font-medium text-sm text-slate-700 px-1">
                {adminTaskStatusLabels[status]} <span className="text-slate-400 font-normal">· {items.length}</span>
              </h3>
              {items.map((t) => (
                <div key={t.id} className="rounded-md border border-black/10 bg-white p-3 text-sm flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{t.title}</span>
                    <form action={deleteAdminTask.bind(null, t.id)}>
                      <button className="text-red-600 text-xs hover:underline shrink-0">Suppr.</button>
                    </form>
                  </div>
                  {t.description && <p className="text-slate-600 whitespace-pre-wrap">{t.description}</p>}
                  {t.link && (
                    <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline text-xs break-all">
                      Ouvrir le document →
                    </a>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    {t.owner ? (
                      <span className="text-xs text-slate-500">{t.owner.displayName}</span>
                    ) : (
                      <span className="text-xs text-slate-400">Sans responsable</span>
                    )}
                    <AdminTaskStatusSelect taskId={t.id} status={t.status} />
                  </div>
                </div>
              ))}
              {items.length === 0 && <p className="text-xs text-slate-500 px-1">Rien ici.</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
