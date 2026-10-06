"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleFavoriteTemplate } from "@/app/actions";

/** ★ / ☆ à côté du choix du modèle de mail : le modèle favori est proposé par défaut pour les nouveaux mails. */
export function FavoriteStar({ templateId, favorite }: { templateId: string; favorite: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(favorite);
  const [pending, start] = useTransition();
  if (templateId.startsWith("builtin:")) return null;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          setOn(!on);
          const r = await toggleFavoriteTemplate(templateId).catch(() => null);
          setOn(r?.favorite === templateId);
          router.refresh();
        })
      }
      title={on ? "Modèle favori (proposé par défaut pour les nouveaux mails) — cliquer pour le retirer" : "Mettre en favori : proposé par défaut pour mes nouveaux mails"}
      aria-pressed={on}
      className={`rounded px-1 text-base leading-none ${on ? "text-amber-500" : "text-slate-300 hover:text-amber-400"}`}
    >
      {on ? "★" : "☆"}
    </button>
  );
}
