"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { triSetPappers } from "@/app/actions";
import { field } from "@/lib/ui";
import { FILLED_LABELS, pappersPage, pappersSearch } from "@/lib/pappersLinks";
import { errorText } from "@/lib/format";

/**
 * Fiche › Informations : le lien Pappers de l'entreprise (copiable), et une case où coller le bon lien. Dès qu'il est collé, le SIREN est enregistré
 * et la fiche se met à jour depuis l'annuaire (raison sociale, NAF, adresse, CA, effectif, dirigeants).
 */
export function PappersLink({ companyId, siren, name }: { companyId: string; siren: string | null; name: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const url = siren ? pappersPage(siren) : null;

  function apply(input: string) {
    if (!input.trim()) return;
    setMsg(null);
    start(async () => {
      try {
        const r = await triSetPappers(companyId, input);
        const changed = r.filled.map((f) => FILLED_LABELS[f] ?? (f.startsWith("dirigeant") ? f : null)).filter(Boolean);
        setMsg(r.warning ? { ok: false, text: r.warning } : { ok: true, text: changed.length ? `Mis à jour depuis Pappers : ${changed.join(", ")}` : "Fiche déjà à jour avec Pappers" });
        setValue("");
        router.refresh();
      } catch (e) {
        setMsg({ ok: false, text: errorText(e, "Lien non reconnu") });
      }
    });
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm" data-testid="pappers-link">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="text-xs font-medium text-slate-500">Pappers</span>
        {url ? (
          <>
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline wrap-anywhere">
              {url.replace(/^https:\/\/www\./, "")} ↗
            </a>
            <button type="button" onClick={() => navigator.clipboard?.writeText(url).then(() => setMsg({ ok: true, text: "Lien copié" }))} className="text-xs font-semibold text-slate-500 hover:text-slate-900 hover:underline">
              Copier
            </button>
          </>
        ) : (
          <a href={pappersSearch(name)} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline">
            Chercher sur Pappers ↗
          </a>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply(value);
        }}
        className="flex items-center gap-2"
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          // Collé = envoyé : pas de bouton à chercher.
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (!text.trim()) return;
            e.preventDefault();
            setValue(text);
            apply(text);
          }}
          disabled={pending}
          placeholder="Coller le lien Pappers : la fiche se met à jour"
          aria-label="Lien Pappers ou SIREN"
          className={`${field} min-w-0 flex-1 py-1.5`}
        />
        {(pending || value.trim()) && (
          <button disabled={pending} className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50">
            {pending ? "Mise à jour…" : "Mettre à jour"}
          </button>
        )}
      </form>
      {msg && <p className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
