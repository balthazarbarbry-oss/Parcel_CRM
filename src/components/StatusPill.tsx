import { statusLabel, statusSolid, type StatusKey } from "@/lib/labels";

/**
 * Pastille de statut d'une entreprise. Un prospect à contacter ET à appeler (email et numéro) a une pastille coupée en deux :
 * moitié rouge « Contacter », moitié violette « Appeler ».
 */
export function StatusPill({ k, compact = false, tiny = false, className = "" }: { k: StatusKey; compact?: boolean; /** Version minuscule des résultats de recherche. */ tiny?: boolean; className?: string }) {
  const size = tiny ? "px-2 py-0.5 text-[10px] font-bold" : compact ? "px-3 py-1.5 text-xs font-bold shadow-sm" : "px-4 py-1.5 text-sm font-semibold";
  if (k === "BOTH") {
    const half = tiny ? "px-1.5 py-0.5 text-[10px] font-bold" : compact ? "px-2.5 py-1.5 text-xs font-bold" : "px-3 py-1.5 text-sm font-semibold";
    return (
      <span title="À contacter (email) et à appeler (numéro)" className={`inline-flex overflow-hidden rounded-full shadow-sm ${className}`}>
        <span className={`${half} bg-red-500 text-white`}>Contacter</span>
        <span className={`${half} bg-violet-500 text-white`}>Appeler</span>
      </span>
    );
  }
  const solid = statusSolid(k);
  return <span className={`inline-block whitespace-nowrap rounded-full ${size} ${solid.bg} ${solid.text} ${className}`}>{statusLabel(k)}</span>;
}
