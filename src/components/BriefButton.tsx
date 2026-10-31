"use client";

import { useState, useTransition } from "react";
import { Sparkles, X } from "lucide-react";
import { generateCompanyBrief } from "@/app/actions";
import { errorText } from "@/lib/format";

/** « Brief IA » : résumé de la fiche juste avant un appel ou une démo (où on en est, interlocuteurs, à creuser, angle). */
export function BriefButton({ companyId, className = "" }: { companyId: string; className?: string }) {
  const [brief, setBrief] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setError(null);
      try {
        setBrief(await generateCompanyBrief(companyId));
      } catch (e) {
        setError(errorText(e, "Brief impossible"));
      }
    });
  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-violet-50 px-3 text-sm font-semibold text-violet-800 ring-1 ring-inset ring-violet-200 hover:bg-violet-100 disabled:opacity-60"
        title="Résumé de la fiche avant un appel ou une démo"
      >
        <Sparkles aria-hidden className="h-4 w-4" />
        {pending ? "Brief en cours…" : "Brief IA"}
      </button>
      {(brief || error) && (
        <div role="dialog" aria-label="Brief IA" className="absolute right-0 z-30 mt-2 w-[min(32rem,90vw)] rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xl">
          <button type="button" onClick={() => (setBrief(null), setError(null))} aria-label="Fermer" className="absolute right-2 top-2 rounded-full p-1 text-slate-500 hover:bg-slate-100">
            <X aria-hidden className="h-4 w-4" />
          </button>
          {error ? <p className="text-red-700">{error}</p> : <p className="whitespace-pre-wrap pr-6 leading-relaxed text-slate-800">{brief}</p>}
        </div>
      )}
    </div>
  );
}
