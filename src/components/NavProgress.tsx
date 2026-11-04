"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Barre de progression en haut de l'écran pendant un changement de page : un clic sur un lien du CRM la lance, elle s'arrête dès que la page
 * (adresse) a changé. Sans elle, une page lourde donne l'impression que le clic n'a rien fait.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = `${pathname}?${search}`;
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    let reset: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setFrom(`${window.location.pathname}?${window.location.search.slice(1)}`);
      clearTimeout(reset);
      reset = setTimeout(() => setFrom(null), 15000);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimeout(reset);
    };
  }, []);

  if (from === null || from !== here) return null;
  return (
    <div role="progressbar" aria-label="Chargement de la page" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]">
      <div className="nav-progress h-full rounded-r-full bg-gradient-to-r from-orange-500 to-amber-400" />
    </div>
  );
}
