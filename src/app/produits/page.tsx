import Link from "next/link";
import { addMonths, addWeeks, format, subMonths, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { createProductTask, deleteProductTask, createGoal, deleteGoal, deleteProductTaskAttachment } from "@/app/actions";
import { productTaskStatusLabels, productTaskStatusOrder, taskBoardStatusColors } from "@/lib/labels";
import { ProductStatusSelect } from "@/components/ProductStatusSelect";
import { AttachmentUploadForm } from "@/components/AttachmentUploadForm";
import { goalsWithProgress, metricOptions } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";
import { isStorageConfigured } from "@/lib/supabaseStorage";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";
const darkFormInput = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm w-full";

export default async function ProduitsPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; date?: string }>;
}) {
  const { p, date } = await searchParams;
  const isMonth = p === "month";
  const period = isMonth ? "MONTH" : "WEEK";
  const parsedDate = date ? new Date(date) : new Date();
  const anchor = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  const [tasks, users, { start, end, goals }] = await Promise.all([
    prisma.productTask.findMany({
      orderBy: { createdAt: "desc" },
      include: { owner: { select: { displayName: true } }, attachments: { orderBy: { createdAt: "asc" } } },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    goalsWithProgress(period, anchor, "TECH"),
  ]);

  const goalHref = (month: boolean, d?: Date) => `/produits?p=${month ? "month" : "week"}${d ? `&date=${format(d, "yyyy-MM-dd")}` : ""}#objectifs`;
  const prevGoal = isMonth ? subMonths(start, 1) : subWeeks(start, 1);
  const nextGoal = isMonth ? addMonths(start, 1) : addWeeks(start, 1);
  const periodLabel = isMonth
    ? format(start, "MMMM yyyy", { locale: fr })
    : `${format(start, "d MMM", { locale: fr })} – ${format(end, "d MMM yyyy", { locale: fr })}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Produits</h1>
        <p className="text-sm text-slate-500">Suivi des avancées techniques sur le produit Parcel.</p>
      </div>

      <section id="objectifs" className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
        <h2 className="font-medium text-lg">Objectifs Tech</h2>

        <div className="flex gap-2 text-sm border-b border-black/10">
          {[{ key: "week", label: "Semaine" }, { key: "month", label: "Mois" }].map((t) => (
            <Link
              key={t.key}
              href={`/produits?p=${t.key}#objectifs`}
              className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
                (t.key === "month") === isMonth
                  ? "border-blue-950 font-medium text-blue-950"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2 text-sm">
          <Link href={goalHref(isMonth, prevGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">←</Link>
          <Link href={goalHref(isMonth)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
            {isMonth ? "Ce mois-ci" : "Cette semaine"}
          </Link>
          <Link href={goalHref(isMonth, nextGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">→</Link>
          <span className="text-slate-600 capitalize ml-2">{periodLabel}</span>
        </div>

        {goals.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun objectif {isMonth ? "mensuel" : "hebdomadaire"} pour Tech.</p>
        ) : (
          <GoalBars goals={goals}>
            {(g) => (
              <form action={deleteGoal.bind(null, g.id)}>
                <button className="text-xs text-red-600 hover:underline">Suppr.</button>
              </form>
            )}
          </GoalBars>
        )}

        <form action={createGoal} className="flex flex-wrap gap-2 items-end pt-2 border-t border-black/10">
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="volet" value="TECH" />
          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[220px]">
            <span className="font-medium text-slate-700">Objectif {isMonth ? "du mois" : "de la semaine"}</span>
            <select name="metric" className={input}>
              {metricOptions().map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-slate-700">Cible</span>
            <input type="number" name="target" min={1} defaultValue={10} required className={`${input} w-24`} />
          </label>
          <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 h-[38px] hover:bg-blue-900">Ajouter</button>
        </form>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {productTaskStatusOrder.map((status) => {
          const items = tasks.filter((t) => t.status === status);
          const colors = taskBoardStatusColors[status];
          return (
            <div key={status} className={`rounded-lg border-2 ${colors.border} ${colors.bg} p-3 flex flex-col gap-2 min-h-[200px]`}>
              <h2 className={`text-lg font-bold px-1 ${colors.title}`}>
                {productTaskStatusLabels[status]} <span className="text-sm font-medium opacity-70">· {items.length}</span>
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

                  {t.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {t.attachments.map((a) => (
                        <div key={a.id} className="relative group">
                          {a.contentType?.startsWith("image/") ? (
                            <a href={a.url} target="_blank" rel="noopener noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={a.url} alt={a.name} className="h-14 w-14 object-cover rounded-md border border-black/10" />
                            </a>
                          ) : (
                            <a
                              href={a.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex h-14 w-14 items-center justify-center rounded-md border border-black/10 bg-slate-50 text-[10px] text-center px-1 text-slate-600 hover:bg-slate-100"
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

                  {isStorageConfigured() && <AttachmentUploadForm taskId={t.id} />}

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
