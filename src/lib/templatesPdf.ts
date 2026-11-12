import { format } from "date-fns";
import { fr } from "date-fns/locale";
import type { CompanyCms } from "@/generated/prisma";
import { LINE, M, MUTED, W, pdfWriter } from "@/lib/pdfWriter";
import { TIERS, TIER_LABELS, TIER_NAMES } from "@/lib/tierRules";
import { MAIL_STEP_LABELS, laneStages, templateStage, type CycleChannel } from "@/lib/salesCycle";
import { companyCmsLabels } from "@/lib/labels";
import { ROLE_LABELS, type RoleFamily } from "@/lib/rolePitch";
import { LINK_RE, stripFormatting } from "@/lib/mailHtml";

type Template = { name: string; subject: string; body: string; stage: string | null; tiers: string[]; cms: CompanyCms[]; sectors: string[]; roles: string[] };

/**
 * Gestion › Modèles › « Exporter en PDF » : les modèles d'un canal, rangés comme à l'écran. Une page par Tier, puis « Communs » (sans Tier) ;
 * dans chaque Tier, les étapes de son schéma dans l'ordre (Mail 1, Relance 1…), une étape vide restant visible.
 */
export async function templatesPdf(templates: Template[], o: { channel: CycleChannel; channelLabel: string; voletLabel: string }) {
  const title = `Modèles ${o.channelLabel} · ${o.voletLabel}`;
  const w = await pdfWriter(title);
  const { write, heading } = w;

  write("PARCEL CRM", { size: 8, f: w.bold, color: MUTED });
  write(title, { size: 18, f: w.bold, gap: 6 });
  write(`${templates.length} modèle(s), édité le ${format(new Date(), "d MMMM yyyy", { locale: fr })} · par Tier, puis par étape du schéma`, { size: 9, color: MUTED });

  [...TIERS, null].forEach((tier, i) => {
    if (i > 0) w.newPage();
    const mine = templates.filter((t) => (tier ? t.tiers.includes(tier) : !t.tiers.length)).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    heading(tier ? `${TIER_NAMES[tier]} · ${TIER_LABELS[tier]}` : "Communs · sans Tier, pour toutes les fiches", 16, i ? 0 : 18);
    const stages = laneStages(o.channel, tier);
    const groups = [
      ...stages.map((s) => ({
        title: `${MAIL_STEP_LABELS[s.key as keyof typeof MAIL_STEP_LABELS] ?? s.label} · ${s.day ? `J+${s.day}` : "J0"}`,
        items: mine.filter((t) => templateStage(t, o.channel) === s.key),
      })),
      { title: "Sans étape", items: mine.filter((t) => !stages.some((s) => s.key === templateStage(t, o.channel))) },
    ].filter((g) => g.items.length || g.title !== "Sans étape");

    for (const g of groups) {
      heading(g.title, 12.5, 14);
      if (!g.items.length) write("Aucun modèle à cette étape.", { size: 9, color: MUTED });
      for (const t of g.items) {
        w.ensure(70);
        w.y -= 4;
        write(t.name, { size: 10.5, f: w.bold });
        const target = [
          t.cms.length && `Plateformes : ${t.cms.map((c) => companyCmsLabels[c]).join(", ")}`,
          t.sectors.length && `Secteurs : ${t.sectors.join(", ")}`,
          t.roles.length && `Fonctions : ${t.roles.map((r) => ROLE_LABELS[r as RoleFamily] ?? r).join(", ")}`,
        ].filter(Boolean);
        if (target.length) write(target.join(" · "), { size: 8.5, color: MUTED });
        if (t.subject.trim()) write(`Objet : ${t.subject.trim()}`, { size: 9.5, f: w.bold, gap: 6 });
        // Texte tel qu'il sera lu : sans les marques **gras**, liens « texte (adresse) ».
        write(stripFormatting(t.body.replace(/\r\n?/g, "\n").replace(LINK_RE, "$1 ($2)")).trim(), { size: 9.5, gap: 3.5 });
        w.y -= 6;
        w.page.drawLine({ start: { x: M, y: w.y }, end: { x: M + W, y: w.y }, thickness: 0.5, color: LINE });
        w.y -= 4;
      }
    }
  });

  return w.save(`Parcel CRM · ${title}`);
}
