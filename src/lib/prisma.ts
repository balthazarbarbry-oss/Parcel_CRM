import { PrismaClient } from "@/generated/prisma";
import { logActivity as writeActivity, withActivityLog } from "@/lib/activity";

/** Client de base (sans journal) : sert au journal lui-même, pour lire l'avant / l'après sans s'enregistrer en boucle. */
const createClients = () => {
  const base = new PrismaClient();
  return { base, prisma: withActivityLog(base) };
};

const globalForPrisma = globalThis as unknown as { prismaClients: ReturnType<typeof createClients> | undefined };
const clients = globalForPrisma.prismaClients ?? createClients();
if (process.env.NODE_ENV !== "production") globalForPrisma.prismaClients = clients;

/** Toutes les écritures sur les fiches, contacts, tâches et l'historique laissent une trace dans le journal d'activité (lib/activity). */
export const prisma = clients.prisma;

/** Trace écrite à la main (opérations groupées faites en SQL ou en lot, résumées en une ligne). */
export const logActivity = (e: Parameters<typeof writeActivity>[1]) => writeActivity(clients.base, e);
