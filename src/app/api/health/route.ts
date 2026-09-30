import { checkSchema } from "@/lib/schemaCheck";

export const dynamic = "force-dynamic";

/** État de la base : colonnes attendues par cette version du CRM (et SQL à lancer dans Supabase s'il en manque). */
export async function GET() {
  try {
    return Response.json(await checkSchema());
  } catch (e) {
    return Response.json({ ok: false, missing: [], sql: "", error: e instanceof Error ? e.message : "Base injoignable" }, { status: 500 });
  }
}
