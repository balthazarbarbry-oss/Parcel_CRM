import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { mergeCompanies } from "@/app/actions";
import { isProspectStatus, pipelineStatusColors, statusName } from "@/lib/labels";
import { normalizeName as norm, domainOf } from "@/lib/dedupe";
import { certainDuplicateGroups } from "@/lib/autoMerge";
import { AutoMergePanel } from "@/components/AutoMergePanel";

export const metadata = { title: "Doublons" };

export const dynamic = "force-dynamic";

const GROUPS_PER_PAGE = 40;

export default async function DuplicatesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  // Fusionner des fiches est réservé aux administrateurs.
  if ((await currentUser())?.role === "RESTRICTED") redirect("/companies");

  const [certain, autoSetting] = await Promise.all([certainDuplicateGroups(), prisma.setting.findUnique({ where: { key: "autoMerge:enabled" } })]);
  const rows = await prisma.company.findMany({
    select: {
      id: true, name: true, website: true, siren: true, city: true, score: true, status: true,
      _count: { select: { contacts: true, interactions: true, calendarEntries: true } },
    },
  });

  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const reasons = new Map<string, Set<string>>();

  const criteria: [string, (r: (typeof rows)[number]) => string][] = [
    ["Même SIREN", (r) => r.siren?.replace(/\s/g, "") ?? ""],
    ["Même site web", (r) => domainOf(r.website)],
    ["Même nom", (r) => (norm(r.name).length >= 3 ? norm(r.name) : "")],
  ];

  for (const [label, key] of criteria) {
    const buckets = new Map<string, string[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      buckets.set(k, [...(buckets.get(k) ?? []), r.id]);
    }
    for (const [k, ids] of buckets) {
      if (ids.length < 2) continue;
      ids.slice(1).forEach((id) => parent.set(find(id), find(ids[0])));
      const rootKey = ids[0];
      const set = reasons.get(rootKey) ?? new Set();
      set.add(`${label} : ${k.length > 30 ? k.slice(0, 30) + "…" : k}`);
      reasons.set(rootKey, set);
    }
  }

  const grouped = new Map<string, typeof rows>();
  for (const r of rows) grouped.set(find(r.id), [...(grouped.get(find(r.id)) ?? []), r]);
  const groups = [...grouped.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      items: [...g].sort(
        (a, b) => (b.score ?? -1) - (a.score ?? -1) || b._count.contacts - a._count.contacts
      ),
      why: [...new Set(g.flatMap((r) => [...(reasons.get(r.id) ?? [])]))],
    }))
    .sort((a, b) => b.items.length - a.items.length);

  const pageCount = Math.max(1, Math.ceil(groups.length / GROUPS_PER_PAGE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(pageParam)) || 1));
  const shown = groups.slice((page - 1) * GROUPS_PER_PAGE, page * GROUPS_PER_PAGE);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/companies" className="text-sm text-slate-500 hover:text-slate-900">← Entreprises</Link>
        <h1 className="text-2xl font-semibold tracking-tight mt-1">Doublons potentiels</h1>
        <p className="text-sm text-slate-500">
          {groups.length} groupe(s) détecté(s) (même SIREN, même site web ou même nom). Choisis la fiche à conserver : les
          contacts, tâches, notes et statuts des autres y sont transférés, puis les autres fiches sont supprimées. Deux
          marques d&apos;une même société ne sont pas forcément des doublons : à toi de juger.
        </p>
      </div>

      <AutoMergePanel
        groups={certain.map((g) => ({ keeper: g.keeper.name, others: g.others.map((o) => o.name), reason: g.reason }))}
        daily={autoSetting?.value !== "off"}
      />

      {shown.length === 0 && (
        <p className="rounded-lg border border-black/10 p-6 text-sm text-slate-600">Aucun doublon détecté.</p>
      )}

      {shown.map((g) => (
        <form key={g.items[0].id} action={mergeCompanies} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-2 bg-slate-50 border-b border-black/10 text-xs text-slate-600 flex flex-wrap gap-2">
            {g.why.map((w) => (
              <span key={w} className="rounded-full bg-white border border-black/10 px-2 py-0.5">{w}</span>
            ))}
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-black/10">
              {g.items.map((r, i) => (
                <tr key={r.id}>
                  <td className="pl-4 pr-2 py-2 w-24">
                    <label className="flex items-center gap-1 text-xs">
                      <input type="radio" name="keeper" value={r.id} defaultChecked={i === 0} required />
                      Garder
                    </label>
                    <input type="hidden" name="ids" value={r.id} />
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/companies/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                    <div className="text-xs text-slate-500">{r.website?.replace(/^https?:\/\//, "") ?? "—"}</div>
                  </td>
                  <td className="px-2 py-2 text-slate-600">{r.city ?? "—"}</td>
                  <td className="px-2 py-2 text-slate-600">{r.score ?? "—"}</td>
                  <td className="px-2 py-2 text-slate-500 text-xs">
                    {r._count.contacts} contact(s) · {r._count.interactions} note(s) · {r._count.calendarEntries} tâche(s)
                  </td>
                  <td className="px-2 py-2 pr-4 text-right">
                    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs whitespace-nowrap ${isProspectStatus(r.status) ? "bg-slate-100 text-slate-700 border-slate-300" : pipelineStatusColors[r.status]}`}>
                      {statusName(r.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-2 border-t border-black/10 bg-slate-50">
            <button className="rounded-md bg-brand text-on-brand text-sm px-4 py-1.5 hover:bg-brand-strong">
              Fusionner ces {g.items.length} fiches
            </button>
          </div>
        </form>
      ))}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          {page > 1 && <Link href={`/companies/duplicates?page=${page - 1}`} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">← Précédent</Link>}
          <span className="text-slate-600">Page {page} / {pageCount}</span>
          {page < pageCount && <Link href={`/companies/duplicates?page=${page + 1}`} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">Suivant →</Link>}
        </div>
      )}
    </div>
  );
}
