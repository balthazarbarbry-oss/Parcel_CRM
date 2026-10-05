"use client";

import { useEffect, useRef } from "react";

/** Publie la hauteur de la barre du haut (--header-h) : les confirmations s'affichent juste dessous, quelle que soit la largeur d'écran. */
export function HeaderHeight() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const header = ref.current?.closest("header");
    if (!header) return;
    const set = () => document.documentElement.style.setProperty("--header-h", `${header.getBoundingClientRect().height}px`);
    set();
    const obs = new ResizeObserver(set);
    obs.observe(header);
    return () => obs.disconnect();
  }, []);
  return <span ref={ref} hidden />;
}
