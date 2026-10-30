import { ChevronDown } from "lucide-react";

/** Téléphone : bloc replié derrière un bouton (filtres, colonne latérale). À partir de la tablette, toujours ouvert. Sans JS : une case à cocher. */
export function MobileFold({ id, label, badge, children }: { id: string; label: string; badge?: number; children: React.ReactNode }) {
  return (
    <>
      <input id={id} type="checkbox" className="peer sr-only" />
      <label
        htmlFor={id}
        className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 peer-focus-visible:outline-2 peer-checked:[&>svg]:rotate-180 md:hidden"
      >
        {label}
        {!!badge && <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-xs font-bold text-white">{badge}</span>}
        <ChevronDown aria-hidden className="ml-auto h-4 w-4 text-slate-400 transition-transform" />
      </label>
      <div className="hidden peer-checked:block md:contents">{children}</div>
    </>
  );
}
