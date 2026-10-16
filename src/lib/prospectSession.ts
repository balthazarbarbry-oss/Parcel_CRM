import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Channel } from "@/lib/outcomes";

/** Une session de prospection : un lot d'entreprises choisi dans la liste, à traiter d'affilée dans le cockpit. */
export type ProspectSession = {
  userId: string;
  channel: Channel;
  /** Entreprises de la session, dans l'ordre de traitement (les plus pertinentes d'abord). */
  companyIds: string[];
  /** Entreprises écartées, avec la raison (pas d'email, pas de numéro, client…). */
  skipped: { name: string; reason: string }[];
  /** Lancée depuis les Listes à prospecter (le retour ramène aux Listes) ; sinon depuis la liste des entreprises. */
  fromLists?: boolean;
  createdAt: number;
};

const PREFIX = "prospectSession:";
const MAX_AGE_MS = 24 * 3600_000;

export async function saveProspectSession(session: Omit<ProspectSession, "createdAt">) {
  // Les sessions vieilles de plus de 24 h sont oubliées au passage.
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: PREFIX } } });
  const expired = rows.filter((r) => {
    try {
      return Date.now() - (JSON.parse(r.value) as ProspectSession).createdAt > MAX_AGE_MS;
    } catch {
      return true;
    }
  });
  if (expired.length) await prisma.setting.deleteMany({ where: { key: { in: expired.map((r) => r.key) } } });

  const id = randomBytes(6).toString("hex");
  await prisma.setting.create({ data: { key: `${PREFIX}${id}`, value: JSON.stringify({ ...session, createdAt: Date.now() }) } });
  return id;
}

/** La session demandée, si elle existe encore et appartient à cet utilisateur. */
export async function loadProspectSession(id: string | undefined, userId: string | undefined): Promise<ProspectSession | null> {
  if (!id || !/^[0-9a-f]{12}$/.test(id) || !userId) return null;
  const row = await prisma.setting.findUnique({ where: { key: `${PREFIX}${id}` } });
  if (!row) return null;
  try {
    const s = JSON.parse(row.value) as ProspectSession;
    return s.userId === userId && Date.now() - s.createdAt <= MAX_AGE_MS ? s : null;
  } catch {
    return null;
  }
}
