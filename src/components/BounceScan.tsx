"use client";

import { useState, useTransition } from "react";
import { scanBounces } from "@/app/actions";

/** Bouton de la page Agenda : relit les mails rejetés de la boîte Gmail (12 derniers mois) pour repérer les adresses invalides. */
export function BounceScan({ className }: { className: string }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<Awaited<ReturnType<typeof scanBounces>> | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={pending} onClick={() => start(async () => setR(await scanBounces()))} className={`${className} self-start disabled:opacity-60`}>
        {pending ? "Lecture de la boîte…" : "Détecter les adresses invalides (12 derniers mois)"}
      </button>
      {r && (
        <div className={`rounded-md border px-3 py-2 ${r.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`} role="status">
          <p>{r.message}</p>
          {r.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {r.details.slice(0, 50).map((d, i) => (
                <li key={i}>{d}</li>
              ))}
              {r.details.length > 50 && <li>… et {r.details.length - 50} autre(s)</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
