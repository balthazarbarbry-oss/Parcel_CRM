import { format, startOfDay } from "date-fns";
import { rerouteUnreachable } from "@/lib/reroute";
import { logActivity, prisma } from "@/lib/prisma";
import { workday } from "@/lib/dates";
import { sweepLeaves } from "@/lib/leaves";
import { sweepDead } from "@/lib/deadContacts";
import { reassignIdle } from "@/lib/reassign";

/**
 * Tâches en retard reprogrammées toutes seules au jour même (au premier jour ouvré le week-end), en gardant leur heure : la prochaine
 * action de la fiche, la pipeline, « Aujourd'hui » et l'agenda montrent la date du jour au lieu d'une date passée. Ensuite le plafond
 * de la journée (dayPlan.balanceDay) étale ce qui dépasse sur les jours suivants.
 * Concerné : les tâches de prospection (appel, mail, relance, LinkedIn) et les tâches de Management. Pas les rendez-vous (démo, visite,
 * autre événement) : une démo passée a eu lieu ou non, ça se note à la main ; la décaler ferait croire à un rendez-vous qui n'existe pas.
 */
export async function rollOverdue(now = new Date()): Promise<number> {
  const target = startOfDay(workday(now));
  // Heure locale gardée (même d'un changement d'heure à l'autre : 14 h 30 reste 14 h 30), millisecondes comprises (rappel à heure fixe).
  // "date" est en UTC ; le calcul passe par le fuseau du serveur, jamais par celui de la session Postgres.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const moved = await prisma.$executeRaw`
    UPDATE "CalendarEntry"
    SET "date" = ((${format(target, "yyyy-MM-dd")}::date + ("date" AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::time) AT TIME ZONE ${tz}) AT TIME ZONE 'UTC', "updatedAt" = now()
    WHERE "status" = 'PLANNED'
      AND "date" < ${startOfDay(now)}::timestamptz AT TIME ZONE 'UTC'
      AND ("type" IN ('CALL', 'EMAIL', 'FOLLOW_UP', 'LINKEDIN') OR ("type" = 'OTHER' AND "assignedTaskId" IS NOT NULL))`;
  if (moved) await logActivity({ kind: "task", action: "update", companyId: null, summary: `${moved} tâche(s) en retard ramenée(s) au ${format(target, "dd/MM")} (reprogrammation automatique)` });
  // Ce qui vient d'arriver aujourd'hui chez quelqu'un qui ne travaille pas ce jour-là passe à son retour.
  if (moved) await sweepLeaves(now);
  return moved;
}

/** Réserve le passage du jour pour cette clé : vrai pour le premier appel de la journée seulement (sûr si deux pages le lancent en même temps). */
async function onceToday(key: string, now: Date) {
  const day = format(now, "yyyy-MM-dd");
  const claimed = await prisma.setting.updateMany({ where: { key, value: { lt: day } }, data: { value: day } });
  return claimed.count > 0 || (await prisma.setting.create({ data: { key, value: day } }).then(() => true).catch(() => false));
}

/** Une fois par jour (premier passage, ou la tâche du matin) : sûr si deux pages le lancent en même temps. */
export async function rollOverdueDaily(now = new Date()): Promise<number | null> {
  // Fiches de Vianney sans contact depuis 3 jours ouvrés : à Balthazar, avant que les journées se préparent.
  if (await onceToday("reassign:lastRun", now)) await reassignIdle(now).catch((e) => console.error("[reassign]", (e as Error).message));
  if (!(await onceToday("rollover:lastRun", now))) return null;
  // Même passage quotidien : adresses invalides et LinkedIn introuvables appliqués à tous les contacts (doublons, imports…).
  await sweepDead().catch((e) => console.error("[dead]", (e as Error).message));
  // Puis les tâches devenues impossibles sur leur canal (appel sans numéro, mail sans adresse) changent de canal ou sortent de la file.
  await rerouteUnreachable().catch((e) => console.error("[reroute]", (e as Error).message));
  return rollOverdue(now);
}
