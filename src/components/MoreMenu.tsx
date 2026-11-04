"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Menu « … » : les actions rares ou dangereuses (supprimer…) loin des contrôles de tous les jours. */
export function MoreMenu({ label = "Plus d'actions", children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      // Un clic dans la fenêtre de confirmation ouverte depuis le menu (« Supprimer le contact ? ») n'est pas un clic à côté : fermer le menu
      // retirerait de la page le formulaire qui attend la réponse, et la suppression ne partirait jamais.
      if ((e.target as Element).closest?.('[aria-modal="true"]')) return;
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
      >
        <MoreHorizontal aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 flex min-w-[14rem] flex-col rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg">
          {children}
        </div>
      )}
    </div>
  );
}
