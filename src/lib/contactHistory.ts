import { prisma } from "@/lib/prisma";
import type { Channel } from "@/lib/outcomes";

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
  const [done, interactions, linkedin] = await Promise.all([
    prisma.calendarEntry.groupBy({
      by: ["companyId", "type"],
      where: { companyId: { in: ids }, status: "DONE", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN"] } },
    }),
    prisma.interaction.groupBy({ by: ["companyId", "type"], where: { companyId: { in: ids }, type: { in: ["CALL", "EMAIL"] } } }),
    prisma.interaction.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, subject: "LinkedIn" } }),
  ]);
  for (const d of done) add(d.companyId, d.type === "CALL" ? "CALL" : d.type === "LINKEDIN" ? "LINKEDIN" : "EMAIL");
  for (const i of interactions) add(i.companyId, i.type === "CALL" ? "CALL" : "EMAIL");
  for (const l of linkedin) add(l.companyId, "LINKEDIN");
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}
