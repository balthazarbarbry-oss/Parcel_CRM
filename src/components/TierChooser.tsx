import Link from "next/link";
import { TierPill } from "@/components/TierPill";
import { MAIL_STEPS, MAIL_STEP_LABELS } from "@/lib/salesCycle";
import { NO_TIER_LABEL, TIER_BLOCKS, TIER_HINTS, TIER_LABELS, TIERS, type Tier } from "@/lib/tierRules";
import type { Channel } from "@/lib/outcomes";

export type TierStats = { CALL: number; EMAIL: number; LINKEDIN: number; WHATSAPP: number; mails: Record<(typeof MAIL_STEPS)[number], number> };

const ROWS: [Channel, string][] = [
  ["CALL", "Appels à faire"],
  ["EMAIL", "Mails à envoyer"],
  ["LINKEDIN", "LinkedIn à faire"],
  ["WHATSAPP", "WhatsApp à faire"],
];

/** Prospecter : avant le cockpit, on choisit son Tier. Un bloc par Tier, à sa couleur, avec ce qu'il y a à faire aujourd'hui sur chaque canal. */
export function TierChooser({ stats, noTier }: { stats: Record<Tier, TierStats>; noTier: number }) {
  const open = (t: Tier, c: Channel) => `/prospecter?tier=${t}&canal=${c}`;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Prospecter</h1>
      <div className="grid gap-4 md:grid-cols-3" data-testid="tier-chooser">
        {TIERS.map((t) => {
          const s = stats[t];
          const first = ROWS.find(([c]) => s[c] > 0)?.[0] ?? "CALL";
          return (
            <section key={t} className={`flex flex-col gap-4 rounded-2xl border-2 p-5 transition-colors ${TIER_BLOCKS[t]}`} data-tier={t}>
              <Link href={open(t, first)} className="flex flex-col gap-1">
                <TierPill tier={t} className="self-start px-2 py-1 text-sm" />
                <span className="text-xl font-semibold">{TIER_LABELS[t]}</span>
                <span className="text-sm opacity-75">{TIER_HINTS[t]}</span>
              </Link>
              <dl className="flex flex-col gap-1">
                {ROWS.map(([c, label]) => (
                  <div key={c}>
                    <Link href={open(t, c)} className="flex items-baseline justify-between gap-2 rounded-lg px-2 py-1 hover:bg-black/5" data-stat={`${t}-${c}`}>
                      <dt className="text-sm font-medium">{label}</dt>
                      <dd className="text-2xl font-semibold tabular-nums">{s[c].toLocaleString("fr-FR")}</dd>
                    </Link>
                    {c === "EMAIL" && (
                      <p className="flex flex-wrap gap-x-3 px-2 text-xs opacity-75">
                        {MAIL_STEPS.map((m) => (
                          <span key={m} data-stat={`${t}-${m}`}>
                            {MAIL_STEP_LABELS[m]} : <strong className="tabular-nums">{s.mails[m].toLocaleString("fr-FR")}</strong>
                          </span>
                        ))}
                      </p>
                    )}
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        <Link href="/prospecter?tier=all&canal=CALL" className="font-medium hover:text-slate-900 hover:underline">
          Tout prospecter, tous Tiers confondus
        </Link>
        {noTier > 0 && (
          <Link href="/listes?liste=ca-non-indique" className="font-medium hover:text-slate-900 hover:underline" data-testid="chooser-no-tier">
            {noTier.toLocaleString("fr-FR")} tâche{noTier > 1 ? "s" : ""} sur des fiches sans Tier ({NO_TIER_LABEL})
          </Link>
        )}
      </p>
    </div>
  );
}
