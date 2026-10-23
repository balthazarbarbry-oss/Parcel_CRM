import { currentUser } from "@/lib/currentUser";
import { weekOf } from "@/lib/weekly";
import { buildWeekReport, getExtras, weekKey } from "@/lib/weekReport";
import { reportPdf } from "@/lib/reportPdf";

export const dynamic = "force-dynamic";

/** PDF du compte rendu de la semaine (?s=lundi) : affiché dans le navigateur, ou téléchargé avec ?download=1. Administrateurs seulement. */
export async function GET(request: Request) {
  const me = await currentUser();
  if (!me || me.role === "RESTRICTED") return new Response("Réservé aux administrateurs", { status: 403 });
  const url = new URL(request.url);
  const s = url.searchParams.get("s");
  const { start } = weekOf(s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00`) : new Date());
  const [report, extras] = await Promise.all([buildWeekReport(start), getExtras(start)]);
  const pdf = await reportPdf(report, extras);
  const filename = `compte-rendu-${weekKey(start)}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
