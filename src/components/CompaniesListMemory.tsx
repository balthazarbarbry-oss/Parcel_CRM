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
export function LastCompaniesLink({ className, children }: { className?: string; children: React.ReactNode }) {
  const href = useSyncExternalStore(subscribe, read, () => "/companies");
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
