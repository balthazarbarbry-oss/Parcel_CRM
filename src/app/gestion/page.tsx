import Link from "next/link";
import { addMonths, addWeeks, format, subMonths, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { createGoal, deleteGoal, createEmailTemplate, deleteEmailTemplate, updateUserVolet } from "@/app/actions";
import { goalsWithProgress, metricOptions } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";
import { voletOrder, voletLabels, voletColors } from "@/lib/labels";
import type { TemplateChannel, Volet } from "@/generated/prisma";

export const dynamic = "force-dynamic";

const channels: { key: TemplateChannel; label: string; hint: string }[] = [
  { key: "EMAIL", label: "Email", hint: "Objet + message, utilisable depuis la fiche entreprise." },
  { key: "LINKEDIN", label: "LinkedIn", hint: "Message de connexion ou de relance à copier-coller." },
  { key: "CALL", label: "Call", hint: "Script d'appel et trame de questions." },
];

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

function isVolet(v: string | undefined): v is Volet {
  return voletOrder.includes(v as Volet);
}

export default async function GestionPage({
  searchParams,
}: {
  searchParams: Promise<{ gv?: string; gp?: string; gdate?: string; tv?: string; tc?: string }>;
}) {
  const sp = await searchParams;

  const goalVolet: Volet = isVolet(sp.gv) ? sp.gv : "SALES";
  const isMonth = sp.gp === "month";
  const period = isMonth ? "MONTH" : "WEEK";
  const parsedGoalDate = sp.gdate ? new Date(sp.gdate) : new Date();
  const goalAnchor = Number.isNaN(parsedGoalDate.getTime()) ? new Date() : parsedGoalDate;

  const templateVolet: Volet = isVolet(sp.tv) ? sp.tv : "SALES";
  const activeChannel = channels.find((c) => c.key === sp.tc) ?? channels[0];

  const [{ start, end, goals }, templates, templateCounts, users] = await Promise.all([
    goalsWithProgress(period, goalAnchor, goalVolet),
    prisma.emailTemplate.findMany({ where: { channel: activeChannel.key, volet: templateVolet }, orderBy: { createdAt: "desc" } }),
    prisma.emailTemplate.groupBy({ by: ["channel", "volet"], _count: true }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  const goalHref = (v: Volet, month: boolean, d?: Date) =>
    `/gestion?gv=${v}&gp=${month ? "month" : "week"}${d ? `&gdate=${format(d, "yyyy-MM-dd")}` : ""}#objectifs`;
  const prevGoal = isMonth ? subMonths(start, 1) : subWeeks(start, 1);
  const nextGoal = isMonth ? addMonths(start, 1) : addWeeks(start, 1);
  const periodLabel = isMonth
    ? format(start, "MMMM yyyy", { locale: fr })
    : `${format(start, "d MMM", { locale: fr })} – ${format(end, "d MMM yyyy", { locale: fr })}`;

  const templateHref = (v: Volet, c: TemplateChannel) => `/gestion?tv=${v}&tc=${c}#modeles`;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Gestion</h1>

      {/* ---------- Objectifs ---------- */}
      <section id="objectifs" className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
        <h2 className="font-medium text-lg">Objectifs</h2>

        <div className="flex gap-2 flex-wrap">
          {voletOrder.map((v) => (
            <Link
              key={v}
              href={goalHref(v, isMonth)}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                v === goalVolet
                  ? `${voletColors[v].bg} ${voletColors[v].text} ${voletColors[v].border}`
                  : "border-black/10 text-slate-500 hover:bg-slate-50"
              }`}
            >
              {voletLabels[v]}
            </Link>
          ))}
        </div>

        <div className="flex gap-2 text-sm border-b border-black/10">
          {[{ key: "week", label: "Semaine" }, { key: "month", label: "Mois" }].map((t) => (
            <Link
              key={t.key}
              href={`/gestion?gv=${goalVolet}&gp=${t.key}#objectifs`}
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
          <Link href={goalHref(goalVolet, isMonth, prevGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">←</Link>
          <Link href={goalHref(goalVolet, isMonth)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
            {isMonth ? "Ce mois-ci" : "Cette semaine"}
          </Link>
          <Link href={goalHref(goalVolet, isMonth, nextGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">→</Link>
          <span className="text-slate-600 capitalize ml-2">{periodLabel}</span>
        </div>

        {goals.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aucun objectif {isMonth ? "mensuel" : "hebdomadaire"} pour {voletLabels[goalVolet]}.
          </p>
        ) : (
          <GoalBars goals={goals}>
            {(g) => (
              <form action={deleteGoal.bind(null, g.id)}>
                <button className="text-xs text-red-600 hover:underline">Suppr.</button>
              </form>
            )}
          </GoalBars>
        )}

        <form action={createGoal} className="rounded-lg border border-black/10 p-4 flex flex-wrap gap-2 items-end">
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="volet" value={goalVolet} />
          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[220px]">
            <span className="font-medium text-slate-700">
              Objectif {isMonth ? "du mois" : "de la semaine"} ({voletLabels[goalVolet]})
            </span>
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

      {/* ---------- Modèles ---------- */}
      <section id="modeles" className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
        <h2 className="font-medium text-lg">Modèles</h2>
        <p className="text-xs text-slate-500">
          Variables disponibles : <code>{"{{prenom}}"}</code>, <code>{"{{nom}}"}</code>, <code>{"{{entreprise}}"}</code>.
        </p>

        <div className="flex gap-2 flex-wrap">
          {voletOrder.map((v) => (
            <Link
              key={v}
              href={templateHref(v, activeChannel.key)}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                v === templateVolet
                  ? `${voletColors[v].bg} ${voletColors[v].text} ${voletColors[v].border}`
                  : "border-black/10 text-slate-500 hover:bg-slate-50"
              }`}
            >
              {voletLabels[v]}
            </Link>
          ))}
        </div>

        <div className="flex gap-2 text-sm border-b border-black/10">
          {channels.map((c) => {
            const n = templateCounts.filter((x) => x.channel === c.key && x.volet === templateVolet).reduce((s, x) => s + x._count, 0);
            return (
              <Link
                key={c.key}
                href={templateHref(templateVolet, c.key)}
                className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
                  c.key === activeChannel.key
                    ? "border-blue-950 font-medium text-blue-950"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                {c.label} <span className="text-xs text-slate-400">({n})</span>
              </Link>
            );
          })}
        </div>

        <p className="text-sm text-slate-500">{activeChannel.hint}</p>

        <form action={createEmailTemplate} className="flex flex-col gap-2 rounded-lg border border-black/10 p-4">
          <input type="hidden" name="channel" value={activeChannel.key} />
          <input type="hidden" name="volet" value={templateVolet} />
          <input name="name" required placeholder="Nom du modèle (ex : Premier contact)" className={input} />
          {activeChannel.key === "EMAIL" && <input name="subject" required placeholder="Objet" className={input} />}
          <textarea
            name="body"
            required
            rows={6}
            placeholder={activeChannel.key === "CALL" ? "Bonjour {{prenom}}, Balthazar de Parcel…" : "Bonjour {{prenom}},\n\n…"}
            className={input}
          />
          <button className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">
            Enregistrer le modèle
          </button>
        </form>

        <ul className="flex flex-col gap-3">
          {templates.map((t) => (
            <li key={t.id} className="rounded-lg border border-black/10 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">{t.name}</span>
                <form action={deleteEmailTemplate.bind(null, t.id)}>
                  <button className="text-red-600 text-xs hover:underline">Supprimer</button>
                </form>
              </div>
              {t.subject && <p className="text-slate-500 mt-1">Objet : {t.subject}</p>}
              <p className="whitespace-pre-wrap text-slate-700 mt-2">{t.body}</p>
            </li>
          ))}
          {templates.length === 0 && (
            <p className="text-sm text-slate-500">Aucun modèle {activeChannel.label} pour {voletLabels[templateVolet]}.</p>
          )}
        </ul>
      </section>

      {/* ---------- Répartition ---------- */}
      <section id="repartition" className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
        <h2 className="font-medium text-lg">Répartition des utilisateurs</h2>
        <p className="text-sm text-slate-500">
          Assigne chaque personne à un volet (Sales, Tech, Admin). C&apos;est une indication d&apos;équipe par défaut,
          indépendante du volet choisi sur chaque tâche individuelle.
        </p>
        <ul className="flex flex-col gap-2">
          {users.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 rounded-md border border-black/10 px-4 py-2.5 text-sm flex-wrap">
              <span className="font-medium">{u.displayName}</span>
              <form action={updateUserVolet.bind(null, u.id)} className="flex items-center gap-2">
                <select name="volet" defaultValue={u.volet ?? ""} className={input}>
                  <option value="">— Non assigné —</option>
                  {voletOrder.map((v) => (
                    <option key={v} value={v}>{voletLabels[v]}</option>
                  ))}
                </select>
                <button className="rounded-md border border-black/15 px-3 py-1.5 text-xs hover:bg-slate-50">Enregistrer</button>
              </form>
            </li>
          ))}
          {users.length === 0 && <p className="text-sm text-slate-500">Aucun utilisateur.</p>}
        </ul>
      </section>
    </div>
  );
}
