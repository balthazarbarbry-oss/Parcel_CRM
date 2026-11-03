import { gptDenied, gptUser } from "@/lib/extensionAuth";
import { marketData } from "@/lib/market";
import { isPeriod } from "@/lib/marketShared";

export const dynamic = "force-dynamic";

/** ChatGPT : la vue Pilotage › Marché (chiffres, entonnoir, secteurs, refus, ce qu'il faut retenir), sans les séries jour par jour ni la carte horaire. */
export async function GET(request: Request) {
  if (!(await gptUser(request))) return gptDenied();
  const sp = new URL(request.url).searchParams;
  const period = sp.get("period");
  const data = await marketData({
    period: isPeriod(period) ? period : "30j",
    sector: sp.get("sector") || undefined,
    tier: sp.get("tier") || undefined,
  });
  return Response.json({ ...data, series: undefined, heat: undefined, users: undefined });
}
