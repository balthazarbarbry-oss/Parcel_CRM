"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Menu « … » : les actions rares ou dangereuses (supprimer…) loin des contrôles de tous les jours. */
export function MoreMenu({ label = "Plus d'actions", children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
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
        className="flex h-9 w-9 items-center justify-center rounded-full border border-black/15 bg-white text-lg leading-none text-slate-600 hover:bg-slate-50"
      >
        ⋯
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 flex min-w-[14rem] flex-col rounded-lg border border-black/10 bg-white p-1.5 text-sm shadow-lg">
          {children}
        </div>
      )}
    </div>
  );
}
