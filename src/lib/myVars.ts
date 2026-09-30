import { prisma } from "@/lib/prisma";

const keyOf = (userId: string) => `myVars:${userId}`;

/** Variables personnelles de l'utilisateur pour les modèles (ex. « Lien Calendly », « Signature »), nom → valeur. */
export async function getMyVars(userId: string | null | undefined): Promise<Record<string, string>> {
  if (!userId) return {};
  const row = await prisma.setting.findUnique({ where: { key: keyOf(userId) } });
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

export async function setMyVars(userId: string, vars: Record<string, string>) {
  await prisma.setting.upsert({
    where: { key: keyOf(userId) },
    create: { key: keyOf(userId), value: JSON.stringify(vars) },
    update: { value: JSON.stringify(vars) },
  });
}
