import { prisma } from "@/lib/prisma";
import { createProductTask, deleteProductTask } from "@/app/actions";
import { productTaskStatusLabels, productTaskStatusOrder } from "@/lib/labels";
import { ProductStatusSelect } from "@/components/ProductStatusSelect";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

export default async function ProduitsPage() {
  const [tasks, users] = await Promise.all([
    prisma.productTask.findMany({ orderBy: { createdAt: "desc" }, include: { owner: { select: { displayName: true } } } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Produits</h1>
        <p className="text-sm text-slate-500">Suivi des avancées techniques sur le produit Parcel.</p>
      </div>

      <form action={createProductTask} className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-2">
        <input name="title" required placeholder="Titre de la tâche" className={input} />
        <textarea name="description" rows={3} placeholder="Description (optionnel)" className={input} />
        {users.length > 0 && (
          <select name="ownerId" defaultValue="" className={`${input} self-start`}>
            <option value="">Sans responsable</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.displayName}</option>
            ))}
          </select>
        )}
        <button className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">
          Ajouter
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {productTaskStatusOrder.map((status) => {
          const items = tasks.filter((t) => t.status === status);
          return (
            <div key={status} className="rounded-lg border border-black/10 bg-slate-50 p-3 flex flex-col gap-2 min-h-[200px]">
              <h2 className="font-medium text-sm text-slate-700 px-1">
                {productTaskStatusLabels[status]} <span className="text-slate-400 font-normal">· {items.length}</span>
              </h2>
              {items.map((t) => (
                <div key={t.id} className="rounded-md border border-black/10 bg-white p-3 text-sm flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{t.title}</span>
                    <form action={deleteProductTask.bind(null, t.id)}>
                      <button className="text-red-600 text-xs hover:underline shrink-0">Suppr.</button>
                    </form>
                  </div>
                  {t.description && <p className="text-slate-600 whitespace-pre-wrap">{t.description}</p>}
                  <div className="flex items-center justify-between gap-2">
                    {t.owner ? (
                      <span className="text-xs text-slate-500">{t.owner.displayName}</span>
                    ) : (
                      <span className="text-xs text-slate-400">Sans responsable</span>
                    )}
                    <ProductStatusSelect taskId={t.id} status={t.status} />
                  </div>
                </div>
              ))}
              {items.length === 0 && <p className="text-xs text-slate-500 px-1">Rien ici.</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
