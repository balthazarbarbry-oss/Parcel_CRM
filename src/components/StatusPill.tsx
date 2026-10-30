import { SPLIT_TONES, statusLabel, statusTone, type StatusKey } from "@/lib/labels";

/**
 * Pastille de statut d'une entreprise, en teinte claire. Un prospect à contacter ET à appeler (email et numéro) a une pastille coupée en deux :
 * moitié rouge « À contacter · », moitié violette « à appeler » : on lit un état, pas deux boutons.
 */
export function StatusPill({ k, compact = false, tiny = false, className = "", label, mono = false }: { k: StatusKey; compact?: boolean; /** Version des résultats de recherche. */ tiny?: boolean; className?: string; /** Nom de l'étape pour le Tier de la fiche (parcours propre à chaque Tier). */ label?: string; /** Neutre (cockpit) : grise le jour, blanche la nuit. */ mono?: boolean }) {
  const size = tiny ? "h-5 px-2 text-xs font-semibold" : compact ? "h-6 px-2.5 text-xs font-semibold" : "h-7 px-3 text-sm font-semibold";
  if (mono) return <span className={`pill-mono inline-flex items-center whitespace-nowrap rounded-full ${size} ${className}`}>{label ?? (k === "BOTH" ? "À contacter · à appeler" : statusLabel(k))}</span>;
  if (k === "BOTH") {
    const half = tiny ? "px-1.5" : compact ? "px-2" : "px-2.5";
    const h = tiny ? "h-5 text-xs" : compact ? "h-6 text-xs" : "h-7 text-sm";
    return (
      <span title="À contacter (email) et à appeler (numéro)" className={`inline-flex overflow-hidden rounded-full font-semibold ring-1 ring-inset ring-slate-200 ${h} ${className}`}>
        <span className={`inline-flex items-center ${half} ${SPLIT_TONES.contact}`}>À contacter ·</span>
        <span className={`inline-flex items-center ${half} ${SPLIT_TONES.call}`}>à appeler</span>
      </span>
    );
  }
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full ${size} ${statusTone(k)} ${className}`}>{label ?? statusLabel(k)}</span>;
}
