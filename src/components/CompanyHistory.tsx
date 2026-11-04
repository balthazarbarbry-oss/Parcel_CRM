"use client";

import Link from "next/link";
import { useUrlParam } from "@/lib/useUrlParam";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { FEED_CATEGORIES, type FeedCategory, type FeedItem } from "@/lib/feedTypes";

/** Historique complet d'une fiche (échanges, notes, statuts, tâches, modifications), filtrable par type et par personne (filtres gardés dans l'adresse). */
export function CompanyHistory({ items, companyId, more }: { items: FeedItem[]; companyId: string; more: boolean }) {
  const [catsParam, setCatsParam] = useUrlParam("hist");
  const [who, setWho] = useUrlParam("histWho");
  const cats = (catsParam?.split(",") ?? []).filter((c): c is FeedCategory => FEED_CATEGORIES.some((f) => f.key === c));
  const setCats = (next: FeedCategory[]) => setCatsParam(next.join(","));
  const people = [...new Map(items.filter((i) => i.who.kind === "team" && i.who.id).map((i) => [i.who.id!, i.who.name])).entries()];
  const shown = items.filter((i) => (!cats.length || cats.includes(i.category)) && (!who || i.who.id === who));
  const chip = (on: boolean) => `rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${on ? "bg-brand text-on-brand ring-slate-900" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => setCats([])} className={chip(!cats.length)}>
          Tout ({items.length})
        </button>
        {FEED_CATEGORIES.map((c) => {
          const n = items.filter((i) => i.category === c.key).length;
          if (!n) return null;
          const on = cats.includes(c.key);
          return (
            <button key={c.key} type="button" onClick={() => setCats(on ? cats.filter((x) => x !== c.key) : [...cats, c.key])} className={chip(on)}>
              {c.label} ({n})
            </button>
          );
        })}
        {people.length > 1 && (
          <select value={who ?? ""} onChange={(e) => setWho(e.target.value || null)} className="ml-auto rounded-md border border-slate-200 px-2 py-1 text-xs">
            <option value="">Tout le monde</option>
            {people.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        )}
      </div>
      <HistoryTimeline items={shown} canDelete personHref={(id) => `/historique?who=${id}&company=${companyId}&period=all`} empty="Rien pour ces filtres." />
      {more && (
        <Link href={`/historique?company=${companyId}&period=all`} className="self-center rounded-md border border-black/15 px-4 py-2 text-sm font-medium hover:bg-slate-50">
          Voir tout l&apos;historique de la fiche →
        </Link>
      )}
    </div>
  );
}
