import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { getSectorExtras } from "@/lib/sectorSettings";
import { sectorNames, suggestSector } from "@/lib/sectors";
import { SectorMapper } from "@/components/SectorMapper";

export const metadata = { title: "Secteurs" };

export const dynamic = "force-dynamic";

/** Standardisation des secteurs : chaque intitulé existant est rattaché à un secteur de la liste (réservé aux administrateurs). */
export default async function SectorsPage() {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") redirect("/companies");

  const [groups, unset, extras] = await Promise.all([
    prisma.company.groupBy({ by: ["sector"], _count: true, where: { sector: { not: null } } }),
    prisma.company.count({ where: { sector: null } }),
    getSectorExtras(),
  ]);
  const options = sectorNames(extras);
  const rows = groups
    .filter((g): g is typeof g & { sector: string } => g.sector !== null)
    .map((g) => ({
      sector: g.sector,
      count: g._count,
      standard: options.includes(g.sector),
      suggestion: suggestSector(g.sector, extras),
    }))
    // À standardiser d'abord (les plus utilisés en tête), puis les secteurs déjà conformes.
    .sort((a, b) => Number(a.standard) - Number(b.standard) || b.count - a.count || a.sector.localeCompare(b.sector, "fr"));

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <Link href="/companies" className="text-sm text-slate-500 hover:text-slate-900">
          ← Entreprises
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Secteurs</h1>
        <p className="text-sm text-slate-600">
          Une seule liste de secteurs, sans doublons (« Sport » et « Sport &amp; outdoor » deviennent le même secteur). Vérifie les regroupements proposés, puis
          applique : toutes les fiches concernées sont mises à jour. {unset > 0 && `${unset.toLocaleString("fr-FR")} fiche(s) n'ont pas de secteur.`}
        </p>
      </div>
      <SectorMapper rows={rows} options={options} extras={extras} />
    </div>
  );
}
