import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { GOOGLE_LOOK_PREFIX, googleSeries, parseAgendaColors, parseGoogleLook, type GoogleLook } from "@/lib/agendaColors";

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

/** Couleur de chaque catégorie de l'agenda (Call de démo, Événement, Suivi de client, Perso, Sport) : réglage d'équipe. */
/** Réglages d'affichage des événements Google listés (catégorie, couleur, fait), par série. */
export async function getGoogleLooks(eventIds: string[]): Promise<Map<string, GoogleLook>> {
  const keys = [...new Set(eventIds.map((id) => `${GOOGLE_LOOK_PREFIX}${googleSeries(id)}`))];
  if (!keys.length) return new Map();
  const rows = await prisma.setting.findMany({ where: { key: { in: keys } } });
  return new Map(rows.map((r) => [r.key.slice(GOOGLE_LOOK_PREFIX.length), parseGoogleLook(r.value)]));
}

export async function getAgendaColors() {
  return parseAgendaColors((await prisma.setting.findUnique({ where: { key: "agenda-colors" } }))?.value);
}
