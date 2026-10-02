"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";

const KEY = "crm.lastCompaniesUrl";
const EVENT = "crm-last-companies-url";

function read() {
  try {
    return sessionStorage.getItem(KEY) ?? "/companies";
  } catch {
    return "/companies";
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** Mémorise la liste Entreprises affichée (filtres, tri, vue, page) pour pouvoir y revenir depuis une fiche. */
export function RememberCompaniesUrl({ href }: { href: string }) {
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, href);
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  }, [href]);
  return null;
}

/** Lien vers la dernière liste Entreprises consultée, avec ses filtres. */
export function LastCompaniesLink({ className, children, ariaCurrent = false }: { className?: string; children: React.ReactNode; ariaCurrent?: boolean }) {
  const href = useSyncExternalStore(subscribe, read, () => "/companies");
  return (
    <Link href={href} className={className} aria-current={ariaCurrent ? "page" : undefined}>
      {children}
    </Link>
  );
}
