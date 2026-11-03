import { currentUser } from "@/lib/currentUser";
import { isPeriod, marketData } from "@/lib/market";
import { pageTitle, toolPageInner, toolPageOuter } from "@/lib/ui";
import { SpaceNav } from "@/components/SpaceNav";
import { MarketView, type MarketFilterValues } from "@/components/MarketView";

export const metadata = { title: "Marché" };

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

/** Pilotage › Marché : où en est la prospection du marché, par secteur, sur une période comparée à la précédente (lib/market). */
export default async function MarketPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filters: MarketFilterValues = {
    period: isPeriod(sp.p) ? sp.p : "30j",
    sector: one(sp.secteur),
    tier: one(sp.tier),
    cms: one(sp.cms),
    owner: one(sp.commercial),
  };
  const [data, user] = await Promise.all([marketData(filters), currentUser()]);
  return (
    <div className={toolPageOuter}>
      <div className={`${toolPageInner} flex flex-col gap-5 pb-10`}>
        <SpaceNav space="pilotage" admin={!!user && user.role !== "RESTRICTED"} />
        <div className="flex flex-col gap-1">
          <h1 className={pageTitle}>Marché</h1>
          <p className="text-sm text-slate-500">Où en est la prospection du marché, secteur par secteur. Survole un graphique pour le détail, « Chiffres » pour le tableau.</p>
        </div>
        <MarketView data={data} filters={filters} />
      </div>
    </div>
  );
}
