"use client";

import { useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { setCompanyTier } from "@/app/actions";
import { NO_TIER_LABEL, TIER_COLORS, TIER_HINTS, TIER_LABELS, TIER_NAMES, TIERS, isTier, type Tier } from "@/lib/tierRules";

/** Pastille du Tier de la fiche, à sa couleur : calculé d'après le CA ; un choix à la main le fige (« Automatique » le rend au calcul). */
export function TierSelect({ companyId, tier, locked, auto }: { companyId: string; tier: string | null; locked: boolean; auto: Tier | null }) {
  const [pending, start] = useTransition();
  const shown = isTier(tier) ? tier : auto;
  return (
    <span
      className={`relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-bold ${shown ? TIER_COLORS[shown] : "bg-white text-slate-600 ring-1 ring-inset ring-slate-300"} ${pending ? "opacity-60" : ""}`}
      title={`${shown ? TIER_HINTS[shown] : "À vérifier sur Pappers"}${locked ? " — choisi à la main" : " — d'après le CA"}`}
      data-testid="tier-select"
      data-tier={shown ?? ""}
    >
      {shown ? `${TIER_NAMES[shown]} · ${TIER_LABELS[shown]}` : NO_TIER_LABEL}
      <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-70" />
      <select
        value={locked && shown ? shown : ""}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          start(() => setCompanyTier(companyId, next));
        }}
        aria-label="Tier"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        <option value="">Automatique ({auto ? TIER_NAMES[auto] : NO_TIER_LABEL})</option>
        {TIERS.map((t) => (
          <option key={t} value={t}>
            {TIER_NAMES[t]} · {TIER_LABELS[t]}
          </option>
        ))}
      </select>
    </span>
  );
}
