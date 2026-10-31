"use client";

import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { createNote } from "@/app/actions";

/**
 * Note rapide, toujours visible en haut de la fiche : on tape, Entrée, c'est enregistré dans l'historique (touche N pour y aller de n'importe où).
 */
export function QuickNote({ companyId, onSaved }: { companyId: string; onSaved?: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      field.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function submit(formData: FormData) {
    start(async () => {
      await createNote(companyId, formData);
      if (field.current) field.current.value = "";
      setSaved(true);
      onSaved?.();
      setTimeout(() => setSaved(false), 2500);
    });
  }

  return (
    <form action={submit} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
      <Pencil aria-hidden className="h-4 w-4 shrink-0 text-slate-500" />
      <input
        ref={field}
        name="content"
        required
        disabled={pending}
        placeholder="Note rapide… (Entrée pour enregistrer)"
        aria-label="Note rapide"
        className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-slate-400"
      />
      <span className="hidden rounded border border-slate-300 px-1.5 text-xs font-semibold text-slate-500 sm:inline" title="Raccourci : touche N">N</span>
      {saved && <span className="text-xs font-semibold text-emerald-700">Note ajoutée</span>}
    </form>
  );
}
