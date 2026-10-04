import { runCron } from "@/lib/cron";
import { frequentJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Toutes les 5 minutes : synchro des boîtes Gmail et enrichissement des nouvelles fiches. */
export async function GET(request: Request) {
  return runCron(request, "tâches fréquentes", frequentJobs);
}
