"use client";

import { useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Filtres d'une liste : elle se met à jour dès qu'un filtre change, sans bouton ; un champ texte attend la fin de la frappe. */
export function AutoFilterForm({ className, children }: { className?: string; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function apply(form: HTMLFormElement) {
    const q = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v) q.append(k, v);
    start(() => router.replace(`${pathname}?${q}`, { scroll: false }));
  }

  return (
    <form
      method="get"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        apply(e.currentTarget);
      }}
      onChange={(e) => {
        const form = e.currentTarget;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => apply(form), (e.target as unknown as HTMLInputElement).type === "text" ? 400 : 0);
      }}
    >
      {children}
    </form>
  );
}
