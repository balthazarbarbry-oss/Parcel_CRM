// Tâche planifiée Netlify (remplace le cron Vercel du même nom, heures UTC) : Chaque matin de semaine : journées préparées, doublons fusionnés, alertes et rapport du jour.
// Elle appelle la route du CRM avec le secret, comme le faisait Vercel. Une tâche planifiée Netlify vit 30 s au plus : on n'attend pas
// la fin du travail (la route, elle, a jusqu'à 60 s), seulement que l'appel soit parti.
const trigger = async () => {
  const base = process.env.APP_URL || process.env.URL;
  try {
    await fetch(`${base}/api/cron/morning`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(25_000) });
  } catch (e) {
    if ((e as Error).name !== "TimeoutError") throw e;
  }
};
export default trigger;

export const config = { schedule: "30 5 * * 1-5" };
