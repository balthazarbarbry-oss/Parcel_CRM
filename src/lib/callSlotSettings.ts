import { prisma } from "@/lib/prisma";
import { CALL_SLOTS_KEY, parseSlots, type Slot } from "@/lib/callSlots";

/** Créneaux d'appels de l'équipe (Gestion › Cycle de vente). */
export async function getCallSlots(): Promise<Slot[]> {
  const row = await prisma.setting.findUnique({ where: { key: CALL_SLOTS_KEY } }).catch(() => null);
  return parseSlots(row?.value);
}
