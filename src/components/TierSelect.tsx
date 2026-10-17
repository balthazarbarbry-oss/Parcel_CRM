"use client";

import { useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { setCompanyTier } from "@/app/actions";
import { TIER_COLORS, TIER_HINTS, TIER_LABELS, TIERS, isTier, type Tier } from "@/lib/tierRules";

/** Niveau de prospection de la fiche (A, B, C), calculé par le CRM ; un choix à la main le fige (« Automatique » le rend au calcul). */
export function TierSelect({ companyId, tier, locked, auto }: { companyId: string; tier: string | null; locked: boolean; auto: Tier }) {
  const [pending, start] = useTransition();
  const shown = isTier(tier) ? tier : auto;
  return (
    <span
      className={`relative inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-bold ${TIER_COLORS[shown]} ${pending ? "opacity-60" : ""}`}
      title={`${TIER_HINTS[shown]}${locked ? " — choisi à la main" : " — calculé par le CRM"}`}
      data-testid="tier-select"
    >
      Niveau {shown} · {TIER_LABELS[shown]}
      {locked && <span className="font-normal opacity-75">(manuel)</span>}
      <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-70" />
      <select
        value={locked ? shown : ""}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          start(() => setCompanyTier(companyId, next));
        }}
        aria-label="Niveau de prospection"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        <option value="">Automatique (calculé : {auto})</option>
        {TIERS.map((t) => (
          <option key={t} value={t}>
            {t} · {TIER_LABELS[t]}
          </option>
        ))}
      </select>
    </span>
  );
}
