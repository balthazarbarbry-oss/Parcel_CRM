"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copier une valeur. `compact` : simple icône (fiche), sinon bouton « Copier ». */
export function CopyButton({ value, compact = false, label }: { value: string; compact?: boolean; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  if (compact)
    return (
      <button
        type="button"
        onClick={copy}
        title={copied ? "Copié" : `Copier ${label ?? value}`}
        aria-label={copied ? "Copié" : `Copier ${label ?? value}`}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        {copied ? <Check aria-hidden className="h-4 w-4 text-emerald-600" /> : <Copy aria-hidden className="h-4 w-4" />}
      </button>
    );
  return (
    <button
      type="button"
      onClick={copy}
      className="rounded-md border border-black/15 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
    >
      {copied ? "Copié !" : "Copier"}
    </button>
  );
}
