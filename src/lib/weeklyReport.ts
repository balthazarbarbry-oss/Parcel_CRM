import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { goalsWithProgress, metricLabel, metricValue, periodRange } from "@/lib/goals";
import { voletLabels, voletOrder } from "@/lib/labels";

const APP_URL = "https://crm.parcel-ia.com";

export async function buildWeeklyReportText() {
  const now = new Date();
  const { start, end } = periodRange("WEEK", now);
  const weekly = await goalsWithProgress("WEEK", now);

  const [callsDone, emailsSent, companiesAdded, won] = await Promise.all([
    metricValue("CALLS_DONE", start, end),
    metricValue("EMAILS_SENT", start, end),
    metricValue("COMPANIES_ADDED", start, end),
    metricValue("STATUS:WON", start, end),
  ]);

  const lines: string[] = [];
  lines.push(`Récap hebdomadaire Parcel CRM`);
  lines.push(`Semaine du ${format(start, "d MMM", { locale: fr })} au ${format(end, "d MMM yyyy", { locale: fr })}`);
  lines.push("");
  lines.push("Activité de la semaine");
  lines.push(`- Appels réalisés : ${callsDone}`);
  lines.push(`- Emails envoyés : ${emailsSent}`);
  lines.push(`- Entreprises ajoutées : ${companiesAdded}`);
  lines.push(`- Deals signés : ${won}`);
  lines.push("");
  lines.push("Objectifs de la semaine");
  for (const v of voletOrder) {
    const goals = weekly.goals.filter((g) => g.volet === v);
    lines.push(`${voletLabels[v]} :`);
    if (goals.length === 0) {
      lines.push("  Aucun objectif défini.");
    } else {
      for (const g of goals) {
        const done = g.value >= g.target ? " ✓" : "";
        lines.push(`  - ${metricLabel(g.metric)} : ${g.value}/${g.target}${done}`);
      }
    }
  }
  lines.push("");
  lines.push(`Voir le détail : ${APP_URL}`);

  return { subject: `Récap hebdomadaire — semaine du ${format(start, "d MMM", { locale: fr })}`, text: lines.join("\n") };
}
