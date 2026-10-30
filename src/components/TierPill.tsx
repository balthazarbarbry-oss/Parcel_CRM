import { TIER_COLORS, TIER_HINTS, TIER_LABELS, TIER_NAMES, isTier } from "@/lib/tierRules";

/** Petite pastille du Tier d'une entreprise, à sa couleur ; rien sans Tier. */
export function TierPill({ tier, className = "", mono = false }: { tier: string | null | undefined; className?: string; /** Neutre (cockpit) : grise le jour, blanche la nuit. */ mono?: boolean }) {
  if (!isTier(tier)) return null;
  return (
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-bold ${mono ? "pill-mono" : TIER_COLORS[tier]} ${className}`} title={`${TIER_LABELS[tier]} · ${TIER_HINTS[tier]}`} data-tier={tier}>
      {TIER_NAMES[tier]}
    </span>
  );
}
