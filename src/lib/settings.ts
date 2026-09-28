import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

export async function getIcsToken() {
  const existing = await prisma.setting.findUnique({ where: { key: "ics_token" } });
  if (existing) return existing.value;
  const value = randomBytes(24).toString("hex");
  await prisma.setting.create({ data: { key: "ics_token", value } });
  return value;
}

export async function getPnlUrl() {
  const existing = await prisma.setting.findUnique({ where: { key: "pnl_url" } });
  return existing?.value ?? null;
}
