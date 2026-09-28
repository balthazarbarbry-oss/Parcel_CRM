import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { createEmailTemplate, deleteEmailTemplate } from "@/app/actions";
import type { TemplateChannel } from "@/generated/prisma";

export const dynamic = "force-dynamic";

const channels: { key: TemplateChannel; label: string; hint: string }[] = [
  { key: "EMAIL", label: "Email", hint: "Objet + message, utilisable depuis la fiche entreprise." },
  { key: "LINKEDIN", label: "LinkedIn", hint: "Message de connexion ou de relance à copier-coller." },
  { key: "CALL", label: "Call", hint: "Script d'appel et trame de questions." },
];

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ cat?: string }>;
}) {
  const { cat } = await searchParams;
  const active = channels.find((c) => c.key === cat) ?? channels[0];

  const [templates, counts] = await Promise.all([
    prisma.emailTemplate.findMany({ where: { channel: active.key }, orderBy: { createdAt: "desc" } }),
    prisma.emailTemplate.groupBy({ by: ["channel"], _count: true }),
  ]);
  const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Modèles</h1>
        <p className="text-sm text-slate-500">
          Variables disponibles : <code>{"{{prenom}}"}</code>, <code>{"{{nom}}"}</code>, <code>{"{{entreprise}}"}</code>.
        </p>
      </div>

      <div className="flex gap-2 text-sm border-b border-black/10">
        {channels.map((c) => {
          const n = counts.find((x) => x.channel === c.key)?._count ?? 0;
          return (
            <Link
              key={c.key}
              href={`/templates?cat=${c.key}`}
              className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
                c.key === active.key
                  ? "border-blue-950 font-medium text-blue-950"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {c.label} <span className="text-xs text-slate-400">({n})</span>
            </Link>
          );
        })}
      </div>

      <p className="text-sm text-slate-500">{active.hint}</p>

      <form action={createEmailTemplate} className="flex flex-col gap-2 rounded-lg border border-black/10 p-5">
        <input type="hidden" name="channel" value={active.key} />
        <input name="name" required placeholder="Nom du modèle (ex : Premier contact)" className={input} />
        {active.key === "EMAIL" && <input name="subject" required placeholder="Objet" className={input} />}
        <textarea
          name="body"
          required
          rows={6}
          placeholder={active.key === "CALL" ? "Bonjour {{prenom}}, Balthazar de Parcel…" : "Bonjour {{prenom}},\n\n…"}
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
        {templates.length === 0 && <p className="text-sm text-slate-500">Aucun modèle {active.label} pour le moment.</p>}
      </ul>
    </div>
  );
}
