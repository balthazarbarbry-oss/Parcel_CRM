import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const CHANNEL_BY_KEY: Record<string, string> = { mail: "EMAIL", linkedin: "LINKEDIN", call: "CALL" };

/**
 * Ancienne page « session » d'Aujourd'hui : « Lancer la session » ouvre désormais le cockpit de prospection (même écran que « Prospecter »).
 * Cette adresse (favoris, anciens liens) y renvoie, avec le même jour et la même personne.
 */
export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string }>;
  searchParams: Promise<{ date?: string; who?: string }>;
}) {
  const { type } = await params;
  const canal = CHANNEL_BY_KEY[type];
  if (!canal) notFound();
  const { date, who } = await searchParams;
  const query = new URLSearchParams({ canal });
  if (date) query.set("jour", date);
  if (who === "all") query.set("who", "all");
  else if (who && who !== "me") {
    query.set("who", "all");
    query.set("owner", who);
  }
  redirect(`/prospecter?${query.toString()}`);
}
