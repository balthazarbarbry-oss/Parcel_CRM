"use client";

import { useSearchParams } from "next/navigation";

/**
 * Filtre gardé dans l'adresse de la page, sans la recharger (history.replaceState, que Next.js synchronise avec useSearchParams) :
 * en revenant sur la page (retour arrière), le filtre est toujours appliqué. Valeur vide = paramètre retiré.
 */
export function useUrlParam(key: string): [string | null, (value: string | null) => void] {
  const params = useSearchParams();
  const set = (value: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  };
  return [params.get(key), set];
}
