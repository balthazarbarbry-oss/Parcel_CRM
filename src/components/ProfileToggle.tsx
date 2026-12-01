"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Pastille du profil (barre du haut) : déplie ou replie la colonne de droite de Ma journée (profil, actions rapides, carte, dernières activités).
 * Repliée par défaut. Hors de Ma journée, un clic y ramène, colonne ouverte.
 */
export function ProfileToggle({ name }: { name: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open) document.documentElement.dataset.aside = "open";
    else delete document.documentElement.dataset.aside;
  }, [open]);

  return (
    <button
      type="button"
      onClick={() => {
        if (pathname !== "/") {
          setOpen(true);
          router.push("/");
        } else setOpen(!open);
      }}
      aria-expanded={open && pathname === "/"}
      aria-label={open ? "Replier le panneau du profil" : "Ouvrir le panneau du profil"}
      title={open ? "Replier le panneau du profil" : "Ouvrir le panneau du profil"}
      data-testid="profile-toggle"
      className="ml-2 flex items-center gap-2 whitespace-nowrap rounded-full py-0.5 pl-0.5 pr-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-xs font-bold text-on-brand ring-2 ring-brand-soft/40" aria-hidden>
        {name.charAt(0).toUpperCase()}
      </span>
      <span className="hidden lg:inline">{name}</span>
    </button>
  );
}
