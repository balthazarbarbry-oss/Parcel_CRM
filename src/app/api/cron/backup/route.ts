import { backupDatabase } from "@/lib/backup";
import { runCron } from "@/lib/cron";
import { purgeTrash } from "@/lib/trash";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Chaque nuit : sauvegarde de la base, puis la corbeille est vidée de ce qui a plus de 30 jours. */
export async function GET(request: Request) {
  return runCron(request, "sauvegarde", async () => ({ ...(await backupDatabase()), purged: (await purgeTrash()).count }));
}
