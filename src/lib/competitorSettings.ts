import { prisma } from "@/lib/prisma";
import { DEFAULT_COMPETITORS } from "@/lib/competitors";

const KEY = "competitor_extras";

/** Concurrents ajoutés à la main (en plus de la liste par défaut). */
export async function getCompetitorExtras(): Promise<string[]> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: KEY } });
    const parsed: unknown = row ? JSON.parse(row.value) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];
  } catch {
    return [];
  }
}

export async function setCompetitorExtras(extras: string[]) {
  const value = JSON.stringify(Array.from(new Set(extras.map((e) => e.trim()).filter(Boolean))));
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Liste complète proposée dans le pop-up : les concurrents par défaut, puis ceux ajoutés. */
export async function getCompetitorOptions(): Promise<string[]> {
  const extras = await getCompetitorExtras();
  return [...DEFAULT_COMPETITORS, ...extras.filter((e) => !DEFAULT_COMPETITORS.some((d) => d.toLowerCase() === e.toLowerCase()))];
}
