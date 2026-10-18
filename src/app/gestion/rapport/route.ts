import { currentUser } from "@/lib/currentUser";
import { buildMondayReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Aperçu du rapport du lundi tel qu'il partirait maintenant (Gestion › Cycle de vente), réservé aux administrateurs. */
export async function GET() {
  const me = await currentUser();
  if (!me || me.role === "RESTRICTED") return new Response("Réservé aux administrateurs", { status: 403 });
  const r = await buildMondayReport();
  const head = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;padding:12px 16px;font-size:13px;color:#475569;border-bottom:1px solid #e2e8f0">
<div><b>De :</b> ${esc(r.from ?? "SMTP du CRM (aucun Gmail connecté)")}</div><div><b>À :</b> ${esc(r.to.join(", ") || "personne")}</div><div><b>Objet :</b> ${esc(r.report.subject)}</div></div>`;
  return new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aperçu du rapport du lundi</title></head><body style="margin:0;background:#fff">${head}${r.report.html}</body></html>`, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
