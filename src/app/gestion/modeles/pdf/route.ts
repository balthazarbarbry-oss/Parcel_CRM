import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { loadCycleDays } from "@/lib/cycleDays";
import { templatesPdf } from "@/lib/templatesPdf";
import { voletLabels } from "@/lib/labels";
import type { TemplateChannel, Volet } from "@/generated/prisma";

export const dynamic = "force-dynamic";

const CHANNELS: Record<TemplateChannel, string> = { EMAIL: "mails", LINKEDIN: "LinkedIn", CALL: "appels", WHATSAPP: "WhatsApp" };

/** PDF des modèles d'un canal et d'un volet (?tc=EMAIL&tv=SALES), par Tier et par étape ; ?download=1 pour le télécharger. Administrateurs seulement. */
export async function GET(request: Request) {
  const me = await currentUser();
  if (!me || me.role === "RESTRICTED") return new Response("Réservé aux administrateurs", { status: 403 });
  const url = new URL(request.url);
  const tc = url.searchParams.get("tc");
  const tv = url.searchParams.get("tv");
  const channel: TemplateChannel = tc && tc in CHANNELS ? (tc as TemplateChannel) : "EMAIL";
  const volet: Volet = tv && tv in voletLabels ? (tv as Volet) : "SALES";
  await loadCycleDays(); // jours des étapes réglés dans Gestion › Cycle de vente
  const templates = await prisma.emailTemplate.findMany({ where: { channel, volet } });
  const pdf = await templatesPdf(templates, { channel, channelLabel: CHANNELS[channel], voletLabel: voletLabels[volet] });
  const filename = `modeles-${CHANNELS[channel].toLowerCase()}-${volet.toLowerCase()}-${format(new Date(), "yyyy-MM-dd")}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
