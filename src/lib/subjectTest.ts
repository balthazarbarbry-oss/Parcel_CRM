import { prisma } from "@/lib/prisma";
import { bestIndex, subjectPattern, type SubjectStat } from "./subjectPattern";

export { bestIndex, pct, subjectPattern, type SubjectStat } from "./subjectPattern";

/**
 * Test d'objets de mail : 3 objets tirés au hasard pour un modèle, comparés sur leur taux de réponse.
 * Tout passe par l'historique : un mail envoyé y est noté avec son objet entre « », une réponse sous « Réponse reçue ».
 */

const KEY = "subjectTest";
// ponytail: seuil fixe ; un vrai test statistique (khi²) si les volumes deviennent importants.
export const MIN_SENT_TO_DECIDE = 30;

type Running = { templateId: string; templateName: string; variants: string[]; startedAt: string };
type Last = { templateName: string; winner: string; stats: SubjectStat[]; endedAt: string; auto: boolean };
type State = { running: Running | null; last: Last | null };

export async function getSubjectTest(): Promise<State> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  if (!row) return { running: null, last: null };
  try {
    return { running: null, last: null, ...(JSON.parse(row.value) as Partial<State>) };
  } catch {
    return { running: null, last: null };
  }
}

async function save(state: State) {
  const value = JSON.stringify(state);
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Objet tiré au hasard si ce modèle est en test, sinon null (on garde l'objet du modèle). */
export async function pickTestSubject(templateId: string | null | undefined): Promise<string | null> {
  if (!templateId) return null;
  const { running } = await getSubjectTest();
  if (!running || running.templateId !== templateId) return null;
  return running.variants[Math.floor(Math.random() * running.variants.length)] ?? null;
}

export async function startSubjectTest(templateId: string, variants: string[]) {
  const clean = [...new Set(variants.map((v) => v.trim().slice(0, 300)).filter(Boolean))];
  if (clean.length < 2) throw new Error("Il faut au moins 2 objets différents");
  const template = await prisma.emailTemplate.findUnique({ where: { id: templateId }, select: { id: true, name: true, channel: true } });
  if (!template || template.channel !== "EMAIL") throw new Error("Modèle de mail introuvable");
  const { last } = await getSubjectTest();
  await save({ running: { templateId, templateName: template.name, variants: clean, startedAt: new Date().toISOString() }, last });
}

/** Arrête le test ; avec un gagnant, son objet devient celui du modèle. */
export async function stopSubjectTest(winnerIndex: number | null, auto = false) {
  const { running, last } = await getSubjectTest();
  if (!running) return null;
  const stats = await subjectTestStats(running);
  const winner = winnerIndex === null ? null : running.variants[winnerIndex];
  if (winner) await prisma.emailTemplate.updateMany({ where: { id: running.templateId }, data: { subject: winner } });
  await save({ running: null, last: winner ? { templateName: running.templateName, winner, stats, endedAt: new Date().toISOString(), auto } : last });
  return winner;
}

/** Envois et réponses par objet depuis le début du test (premier mail de chaque contact, les relances « Re: » exclues). */
export async function subjectTestStats(running: Running): Promise<SubjectStat[]> {
  const since = new Date(running.startedAt);
  const [sent, replies] = await Promise.all([
    prisma.interaction.findMany({
      where: { type: "EMAIL", date: { gte: since }, content: { contains: "«" } },
      select: { companyId: true, contactId: true, date: true, content: true },
      orderBy: { date: "asc" },
    }),
    prisma.interaction.findMany({ where: { subject: "Réponse reçue", date: { gte: since } }, select: { companyId: true, contactId: true, date: true } }),
  ]);
  const patterns = running.variants.map(subjectPattern);
  const stats = running.variants.map((subject) => ({ subject, sent: 0, replies: 0, rate: 0 }));
  const seen = new Set<string>();
  for (const mail of sent) {
    if (/«\s*re\s*:/i.test(mail.content)) continue;
    const i = patterns.findIndex((p) => p.test(mail.content));
    const key = `${mail.companyId}:${mail.contactId ?? ""}`;
    if (i < 0 || seen.has(key)) continue;
    seen.add(key);
    stats[i].sent++;
    const replied = replies.some(
      (r) => r.companyId === mail.companyId && r.date > mail.date && (!mail.contactId || !r.contactId || r.contactId === mail.contactId)
    );
    if (replied) stats[i].replies++;
  }
  for (const s of stats) s.rate = s.sent ? s.replies / s.sent : 0;
  return stats;
}

/** Bilan du vendredi : assez d'envois → le meilleur objet est gardé ; sinon le test continue une semaine de plus. */
export async function settleSubjectTest() {
  const { running } = await getSubjectTest();
  if (!running) return null;
  const stats = await subjectTestStats(running);
  if (stats.reduce((n, s) => n + s.sent, 0) < MIN_SENT_TO_DECIDE) return null;
  return stopSubjectTest(bestIndex(stats), true);
}

