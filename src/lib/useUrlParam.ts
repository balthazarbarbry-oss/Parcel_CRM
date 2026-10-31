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
    // État vide : Next.js ignore un état qui porte déjà ses marqueurs internes et ne mettrait pas useSearchParams à jour.
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  };
  return [params.get(key), set];
}
