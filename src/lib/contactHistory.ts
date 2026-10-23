import { prisma } from "@/lib/prisma";
import { CHANNEL_ENTRY_TYPES, type Channel } from "@/lib/outcomes";

/**
 * Canaux par lesquels chaque entreprise a déjà été contactée (tâche de prospection faite, appel ou mail noté, message LinkedIn noté).
 * Sert à situer l'entreprise dans la pipe : jamais contactée (nouveau prospect) ou déjà en séquence (une étape de plus, pas un premier contact).
 */
export async function contactedChannels(companyIds: string[]): Promise<Map<string, Channel[]>> {
  const ids = [...new Set(companyIds)].slice(0, 2000);
  const out = new Map<string, Set<Channel>>();
  if (!ids.length) return new Map();
  const add = (id: string | null, c: Channel) => {
    if (!id) return;
    const set = out.get(id) ?? new Set<Channel>();
    set.add(c);
    out.set(id, set);
  };
  const [done, interactions, linkedin, whatsapp] = await Promise.all([
    prisma.calendarEntry.groupBy({
      by: ["companyId", "type"],
      where: { companyId: { in: ids }, status: "DONE", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] } },
    }),
    prisma.interaction.groupBy({ by: ["companyId", "type"], where: { companyId: { in: ids }, type: { in: ["CALL", "EMAIL"] } } }),
    prisma.interaction.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, subject: "LinkedIn" } }),
    prisma.interaction.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, subject: "WhatsApp" } }),
  ]);
  for (const d of done) add(d.companyId, d.type === "CALL" ? "CALL" : d.type === "LINKEDIN" ? "LINKEDIN" : d.type === "WHATSAPP" ? "WHATSAPP" : "EMAIL");
  for (const i of interactions) add(i.companyId, i.type === "CALL" ? "CALL" : "EMAIL");
  for (const l of linkedin) add(l.companyId, "LINKEDIN");
  for (const w of whatsapp) add(w.companyId, "WHATSAPP");
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/**
 * Dernier contact avec chaque personne de l'entreprise sur un canal (tâche faite, appel ou mail noté), en ms par identifiant de contact.
 * Une trace sans contact précis compte pour le contact de tête (`leadId`).
 */
export async function lastContactByContact(companyId: string, channel: Channel, leadId: string | null): Promise<Map<string, number>> {
  const [entries, interactions] = await Promise.all([
    prisma.calendarEntry.findMany({ where: { companyId, status: "DONE", type: { in: [...CHANNEL_ENTRY_TYPES[channel]] } }, select: { contactId: true, completedAt: true, date: true } }),
    // LinkedIn : les échanges sont notés comme des notes « LinkedIn ».
    prisma.interaction.findMany({
      where: channel === "LINKEDIN" ? { companyId, subject: "LinkedIn" } : channel === "WHATSAPP" ? { companyId, subject: "WhatsApp" } : { companyId, type: channel },
      select: { contactId: true, date: true },
    }),
  ]);
  const last = new Map<string, number>();
  const note = (contactId: string | null, at: Date) => {
    const id = contactId ?? leadId;
    if (id) last.set(id, Math.max(last.get(id) ?? 0, at.getTime()));
  };
  for (const e of entries) note(e.contactId, e.completedAt ?? e.date);
  for (const i of interactions) note(i.contactId, i.date);
  return last;
}
