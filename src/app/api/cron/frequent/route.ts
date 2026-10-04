import { runCron } from "@/lib/cron";
import { frequentJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Chaque nuit (plan Hobby de Vercel : une fois par jour au plus) : synchro des boîtes Gmail et enrichissement des nouvelles fiches. */
export async function GET(request: Request) {
  return runCron(request, "tâches fréquentes", frequentJobs);
}
