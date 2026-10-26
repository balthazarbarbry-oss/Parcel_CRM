"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun, SunMoon } from "lucide-react";

type Mode = "auto" | "dark" | "light";
const NEXT: Record<Mode, Mode> = { dark: "light", light: "auto", auto: "dark" };
const LABEL: Record<Mode, string> = { auto: "Mode : automatique (suit l'ordinateur)", dark: "Mode : nuit", light: "Mode : clair" };

const read = (): Mode => {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "auto" ? t : "dark";
  } catch {
    return "dark";
  }
};
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("themechange", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("themechange", cb);
  };
};

/** Mode nuit par défaut, jour ou automatique (suit l'ordinateur) ; retenu sur cet appareil (le script de app/layout.tsx l'applique avant l'affichage). */
export function ThemeToggle({ className }: { className: string }) {
  const mode = useSyncExternalStore(subscribe, read, () => "dark" as Mode);

  function cycle() {
    const next = NEXT[mode];
    try {
      if (next === "dark") localStorage.removeItem("theme");
      else localStorage.setItem("theme", next);
    } catch {}
    const dark = next === "dark" || (next === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    window.dispatchEvent(new Event("themechange"));
  }

  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : SunMoon;
  return (
    <button type="button" onClick={cycle} title={`${LABEL[mode]} — cliquer pour changer`} aria-label={LABEL[mode]} className={className} data-testid="theme-toggle" data-mode={mode}>
      <Icon aria-hidden className="h-5 w-5" />
    </button>
  );
}
