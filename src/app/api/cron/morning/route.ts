import { runCron } from "@/lib/cron";
import { morningRoutine } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Chaque matin de semaine : journées préparées, doublons fusionnés, alertes et rapport du jour. */
export async function GET(request: Request) {
  return runCron(request, "routine du matin", morningRoutine);
}
