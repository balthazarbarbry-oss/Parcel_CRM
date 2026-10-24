import { prisma } from "@/lib/prisma";
import type { PainNode } from "@/lib/painPoints";

/** Grille des pain points, rangée dans un réglage (Setting) : une petite liste de segments, modifiée à la main dans Gestion › Pain points. */
const KEY = "pain-grid";

export async function getPainGrid(): Promise<PainNode[]> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  return row ? ((JSON.parse(row.value) as { nodes?: PainNode[] }).nodes ?? []) : [];
}

export async function updatePainGrid(fn: (nodes: PainNode[]) => PainNode[]) {
  const value = JSON.stringify({ nodes: fn(await getPainGrid()) });
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}
