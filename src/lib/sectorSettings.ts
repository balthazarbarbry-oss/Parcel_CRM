import { prisma } from "@/lib/prisma";
import { sectorNames } from "@/lib/sectors";

const KEY = "sector_extras";

/** Secteurs ajoutés à la main (en plus de la liste standard), enregistrés dans les réglages. */
export async function getSectorExtras(): Promise<string[]> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: KEY } });
    const parsed: unknown = row ? JSON.parse(row.value) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];
  } catch {
    return [];
  }
}

export async function setSectorExtras(extras: string[]) {
  const value = JSON.stringify(Array.from(new Set(extras.map((e) => e.trim()).filter(Boolean))));
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Liste complète des secteurs pour les menus déroulants. */
export async function getSectorOptions(): Promise<string[]> {
  return sectorNames(await getSectorExtras());
}
