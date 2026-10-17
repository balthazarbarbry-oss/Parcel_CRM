"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { personalizeCompanyMails } from "@/app/actions";

/**
 * Remplit les observations du mail ([Univers], [Catégorie], [Cas d'usage]…) avec l'IA, d'après le site de la boutique.
 * `done` : déjà personnalisée (le bouton propose alors de relire le site).
 */
export function PersonalizeButton({ companyId, done }: { companyId: string; done: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await personalizeCompanyMails(companyId).catch(() => ({ ok: false, filled: 0 }));
            setMsg(r.ok ? null : "Site illisible : complète les crochets orange à la main");
            router.refresh();
          })
        }
        className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50 px-3 py-1.5 text-sm font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-60"
        title="L'IA lit la page d'accueil et remplit les crochets à observer (univers, catégorie, cas d'usage, question client…)"
        data-testid="personalize"
      >
        <Sparkles aria-hidden className="h-4 w-4" />
        {pending ? "Lecture du site…" : done ? "Relire le site (IA)" : "Personnaliser avec l'IA"}
      </button>
      {msg && <span className="text-xs text-slate-500">{msg}</span>}
    </span>
  );
}
