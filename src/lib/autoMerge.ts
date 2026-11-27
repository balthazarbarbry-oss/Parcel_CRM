import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { domainOf, normalizeName } from "@/lib/dedupe";
import type { PipelineStatus } from "@/generated/prisma";

/**
 * Fusion des doublons d'entreprises.
 * - mergeInto : regroupe des fiches sur une seule (contacts, tâches, historique, statuts repris ; champs vides complétés ; notes ajoutées).
 * - Fusion automatique, seulement quand on est sûr : deux critères concordants parmi « même SIREN », « même site », « même nom »
 *   (un SIREN commun seul ne suffit pas : une même société peut avoir plusieurs boutiques ; un site de réseau social ne compte pas).
 *   La fiche gardée est la plus avancée dans la pipe, puis la plus active, puis la plus ancienne. Une note sur la fiche dit ce qui a été fusionné.
 */
const FIELDS = [
  "legalName", "website", "sector", "size", "city", "siren", "naf", "revenue", "revenueYear",
  "address", "postalCode", "department", "linkedin", "instagram", "facebook",
] as const;

export async function mergeInto(keeperId: string, otherIds: string[]) {
  const keeper = await prisma.company.findUnique({ where: { id: keeperId }, include: { contacts: true } });
  if (!keeper) throw new Error("Fiche introuvable");
  const others = await prisma.company.findMany({ where: { id: { in: otherIds.filter((id) => id !== keeperId) } }, include: { contacts: true } });

  const seen = new Set(keeper.contacts.flatMap((c) => [c.email?.toLowerCase(), c.name.toLowerCase()].filter(Boolean) as string[]));
  const patch: Record<string, unknown> = {};
  const extraNotes: string[] = [];
  let bestScore = keeper.score;

  for (const other of others) {
    for (const f of FIELDS) {
      if ((keeper[f] == null || keeper[f] === "") && other[f] != null && other[f] !== "" && patch[f] == null) patch[f] = other[f];
    }
    if (other.score != null && (bestScore == null || other.score > bestScore)) bestScore = other.score;
    if (other.notes && other.notes !== keeper.notes) extraNotes.push(`— Fusionné depuis « ${other.name} » —\n${other.notes}`);

    for (const c of other.contacts) {
      const keys = [c.email?.toLowerCase(), c.name.toLowerCase()].filter(Boolean) as string[];
      if (keys.some((k) => seen.has(k))) {
        await prisma.contact.delete({ where: { id: c.id } });
      } else {
        keys.forEach((k) => seen.add(k));
        await prisma.contact.update({ where: { id: c.id }, data: { companyId: keeperId, isPrimary: false } });
      }
    }
    await prisma.interaction.updateMany({ where: { companyId: other.id }, data: { companyId: keeperId } });
    await prisma.calendarEntry.updateMany({ where: { companyId: other.id }, data: { companyId: keeperId } });
    await prisma.statusChange.updateMany({ where: { companyId: other.id }, data: { companyId: keeperId } });
    await prisma.company.delete({ where: { id: other.id } });
  }

  await prisma.company.update({
    where: { id: keeperId },
    data: { ...patch, score: bestScore, notes: [keeper.notes, ...extraNotes].filter(Boolean).join("\n\n") || null },
  });
  const contacts = await prisma.contact.findMany({ where: { companyId: keeperId }, orderBy: { createdAt: "asc" } });
  if (contacts.length && !contacts.some((c) => c.isPrimary)) await prisma.contact.update({ where: { id: contacts[0].id }, data: { isPrimary: true } });
  return others.map((o) => o.name);
}

/** Sites qui ne désignent pas une entreprise (réseaux sociaux, places de marché, liens d'agrégation). */
const SHARED_HOSTS = /(^|\.)(facebook|instagram|linkedin|tiktok|twitter|x|youtube|linktr|linktree|etsy|amazon|ebay|leboncoin|vinted|wix|wixsite|google|sites\.google|bit|beacons|pinterest)\.[a-z.]+$/;
const sirenOf = (s: string | null) => {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(0, 9) : "";
};
const siteOf = (w: string | null) => {
  const d = domainOf(w);
  return d && d.includes(".") && !SHARED_HOSTS.test(d) ? d : "";
};
const nameOf = (n: string) => {
  const k = normalizeName(n);
  return k.length >= 4 ? k : "";
};

type Row = { id: string; name: string; siren: string | null; website: string | null; status: PipelineStatus; createdAt: Date; _count: { contacts: number; interactions: number; calendarEntries: number } };
export type CertainGroup = { keeper: Row; others: Row[]; reason: string };

const RANK: Record<PipelineStatus, number> = {
  TO_CONTACT: 0, TO_CALL: 0, ON_HOLD: 1, LOST: 0, DEMO_SCHEDULED: 2, STANDBY: 2, DORMANT: 2, AWAITING_TEST: 3, TESTING: 4, PILOT_1: 5, PILOT_2: 6, AWAITING_PRODUCTION: 7, DEPLOYMENT: 8,
};
const activity = (r: Row) => r._count.contacts + r._count.interactions + r._count.calendarEntries;

/** Groupes de fiches qui sont certainement la même entreprise (deux critères concordants). */
export async function certainDuplicateGroups(): Promise<CertainGroup[]> {
  const rows: Row[] = await prisma.company.findMany({
    select: { id: true, name: true, siren: true, website: true, status: true, createdAt: true, _count: { select: { contacts: true, interactions: true, calendarEntries: true } } },
  });
  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const why = new Map<string, string>();
  const pairs: [string, (r: Row) => string][] = [
    ["même SIREN et même nom", (r) => (sirenOf(r.siren) && nameOf(r.name) ? `${sirenOf(r.siren)}|${nameOf(r.name)}` : "")],
    ["même SIREN et même site", (r) => (sirenOf(r.siren) && siteOf(r.website) ? `${sirenOf(r.siren)}|${siteOf(r.website)}` : "")],
    ["même site et même nom", (r) => (siteOf(r.website) && nameOf(r.name) ? `${siteOf(r.website)}|${nameOf(r.name)}` : "")],
  ];
  for (const [label, key] of pairs) {
    const buckets = new Map<string, string[]>();
    for (const r of rows) {
      const k = key(r);
      if (k) buckets.set(k, [...(buckets.get(k) ?? []), r.id]);
    }
    for (const ids of buckets.values()) {
      if (ids.length < 2) continue;
      for (const id of ids.slice(1)) parent.set(find(id), find(ids[0]));
      for (const id of ids) if (!why.has(id)) why.set(id, label);
    }
  }
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(find(r.id), [...(groups.get(find(r.id)) ?? []), r]);
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const sorted = [...g].sort((a, b) => RANK[b.status] - RANK[a.status] || activity(b) - activity(a) || a.createdAt.getTime() - b.createdAt.getTime());
      return { keeper: sorted[0], others: sorted.slice(1), reason: why.get(sorted[1].id) ?? why.get(sorted[0].id) ?? "doublon" };
    });
}

/** Fusionne tous les doublons certains ; une note sur chaque fiche gardée dit ce qui a été repris. */
export async function autoMergeAll(authorName: string | null = null): Promise<{ groups: number; removed: number; details: string[] }> {
  const groups = await certainDuplicateGroups();
  const details: string[] = [];
  let removed = 0;
  for (const g of groups) {
    try {
      const names = await mergeInto(g.keeper.id, g.others.map((o) => o.id));
      removed += names.length;
      await prisma.interaction.create({
        data: {
          companyId: g.keeper.id,
          type: "NOTE",
          subject: "Fusion automatique",
          content: `Doublon fusionné automatiquement (${g.reason}) : ${names.map((n) => `« ${n} »`).join(", ")}. Contacts, tâches, historique et statuts repris sur cette fiche.`,
          authorName,
        },
      });
      details.push(`${g.keeper.name} ← ${names.join(", ")} (${g.reason})`);
    } catch (e) {
      console.error("Fusion automatique impossible", g.keeper.id, e);
    }
  }
  return { groups: groups.length, removed, details };
}

/** Passage quotidien (au premier chargement du jour d'une page d'administrateur) : rien si déjà fait aujourd'hui ou si désactivé. */
export async function dailyAutoMerge() {
  if ((await prisma.setting.findUnique({ where: { key: "autoMerge:enabled" } }))?.value === "off") return null;
  const day = format(new Date(), "yyyy-MM-dd");
  const key = "autoMerge:lastRun";
  const claimed = await prisma.setting.updateMany({ where: { key, value: { lt: day } }, data: { value: day } });
  if (!claimed.count) {
    const created = await prisma.setting.create({ data: { key, value: day } }).then(() => true).catch(() => false);
    if (!created) return null;
  }
  return autoMergeAll("Fusion automatique");
}
