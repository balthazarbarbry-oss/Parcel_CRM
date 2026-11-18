"use client";

import Link from "next/link";
import { Bell, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Notice } from "@/lib/notifications";

/**
 * Ce que le navigateur retient : notifications lues dans la cloche (pastille rouge), 30 jours au plus. Celles déjà apparues à l'écran sont
 * retenues par le serveur (« fresh ») : une notification ne surgit qu'une fois, quels que soient l'onglet ou l'appareil.
 */
const STORE = "crm.notifications";
type Memory = Record<string, { s: "shown" | "read"; t: number }>;
function loadMemory(): Memory {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Memory;
    const limit = Date.now() - 30 * 86_400_000;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => v && v.t > limit));
  } catch {
    return {};
  }
}
function saveMemory(m: Memory) {
  try {
    localStorage.setItem(STORE, JSON.stringify(m));
  } catch {}
}

const POLL_MS = 60_000;
/** Onglet caché (autre onglet, autre application) : un passage toutes les 5 minutes suffit (un rendez-vous est annoncé 15 min avant). */
const HIDDEN_POLL_MS = 5 * 60_000;

/** Réponses d'un prospect : vert si positive, rouge si négative, gris quand l'IA ne sait pas (ou n'a pas lu la réponse). */
const TONE = {
  positive: { row: "border-emerald-500 bg-emerald-50 hover:bg-emerald-100", toast: "bg-emerald-50 text-emerald-950 ring-emerald-300", body: "text-emerald-800", dot: "🟢" },
  negative: { row: "border-red-500 bg-red-50 hover:bg-red-100", toast: "bg-red-50 text-red-950 ring-red-300", body: "text-red-800", dot: "🔴" },
  unknown: { row: "border-slate-400 bg-slate-100 hover:bg-slate-200", toast: "bg-slate-200 text-slate-900 ring-slate-300", body: "text-slate-600", dot: "⚪" },
} as const;

/**
 * Cloche de la barre du haut : les notifications de la journée (rappel promis qui approche, démo, réponse d'un prospect, journée prête,
 * coup de pouce, bilan). Les nouvelles apparaissent aussi à l'écran, et en notification du navigateur pour les urgentes.
 */
export function NotificationCenter() {
  const [items, setItems] = useState<Notice[]>([]);
  const [toasts, setToasts] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported" | null>(null);
  const memory = useRef<Memory | null>(null);
  const lastPoll = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  // Position de la liste : sous la cloche, toujours entière dans l'écran (la barre du haut change de forme selon la largeur).
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);

  const tick = useCallback(async () => {
    if (document.visibilityState !== "visible" && Date.now() - lastPoll.current < HIDDEN_POLL_MS - 5000) return;
    lastPoll.current = Date.now();
    let data: Notice[];
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      data = (await res.json()) as Notice[];
    } catch {
      return;
    }
    // Relu à chaque fois : un autre onglet a pu marquer des notifications comme lues.
    const mem = (memory.current = loadMemory());
    const fresh = data.filter((n) => n.fresh);
    const canNotify = typeof Notification !== "undefined" && Notification.permission === "granted";
    for (const n of fresh) {
      if (canNotify && (n.urgent || n.kind === "brief") && !(n.kind === "message" && window.location.pathname.startsWith("/messages") && document.hasFocus())) {
        try {
          const notif = new Notification(n.tone ? `${TONE[n.tone].dot} ${n.title}` : n.title, { body: n.body, tag: n.id });
          notif.onclick = () => {
            window.focus();
            if (n.href) window.location.assign(n.href);
          };
        } catch {}
      }
    }
    setItems(data);
    setUnread(data.filter((n) => mem[n.id]?.s !== "read").length);
    // Sur la messagerie, les nouveaux messages s'affichent déjà dans le fil : pas d'alerte en plus.
    const shown = window.location.pathname.startsWith("/messages") ? fresh.filter((n) => n.kind !== "message") : fresh;
    if (shown.length) setToasts((t) => [...shown, ...t.filter((x) => !shown.some((f) => f.id === x.id))].slice(0, 3));
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);

  useEffect(() => {
    const first = setTimeout(tick, 1500);
    const timer = setInterval(tick, POLL_MS);
    const onFocus = () => tick();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [tick]);

  // Les alertes non urgentes s'effacent toutes seules ; les urgentes restent jusqu'à ce qu'on les ferme.
  useEffect(() => {
    if (!toasts.some((t) => !t.urgent)) return;
    const timer = setTimeout(() => setToasts((t) => t.filter((x) => x.urgent)), 12_000);
    return () => clearTimeout(timer);
  }, [toasts]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      const r = bell.current?.getBoundingClientRect();
      if (r) {
        const width = Math.min(380, window.innerWidth - 32);
        const left = Math.max(16, Math.min(r.right - width, window.innerWidth - width - 16));
        // Cloche en bas de l'écran (barre d'outils en bas à droite) : le panneau s'ouvre au-dessus.
        setPos(r.top > window.innerHeight / 2 ? { bottom: window.innerHeight - r.top + 8, left, width } : { top: r.bottom + 8, left, width });
      }
      const mem = (memory.current = loadMemory());
      for (const n of items) mem[n.id] = { s: "read", t: Date.now() };
      saveMemory(mem);
      setUnread(0);
    }
  }

  const dismiss = (id: string) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <div ref={root} className="relative">
      <button
        ref={bell}
        type="button"
        onClick={toggle}
        title="Notifications"
        aria-label={unread ? `Notifications : ${unread} nouvelle(s)` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      >
        <Bell aria-hidden className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          style={pos ? { top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width } : undefined}
          className="fixed z-50 overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl ring-1 ring-black/10"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="font-semibold">Notifications</p>
            <Link href="/" onClick={() => setOpen(false)} className="text-sm font-semibold text-blue-800 hover:underline">
              Ma journée →
            </Link>
          </div>
          {permission === "default" && (
            <button
              type="button"
              onClick={async () => setPermission(await Notification.requestPermission())}
              className="flex w-full items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2.5 text-left text-sm font-medium text-amber-900 hover:bg-amber-100"
            >
              Activer les notifications du navigateur (rappels promis, démos, réponses)
            </button>
          )}
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">Rien de neuf pour l&apos;instant</p>
          ) : (
            <ul className="max-h-[60dvh] divide-y divide-slate-100 overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={n.href ?? "/today"}
                    onClick={() => setOpen(false)}
                    data-tone={n.tone}
                    className={`flex flex-col gap-0.5 border-l-4 px-4 py-3 ${n.tone ? TONE[n.tone].row : `hover:bg-slate-50 ${n.urgent ? "border-amber-400" : "border-transparent"}`}`}
                  >
                    <span className="text-sm font-semibold">{n.title}</span>
                    {n.body && <span className={`text-sm ${n.tone ? TONE[n.tone].body : "text-slate-600"}`}>{n.body}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-[calc(var(--rail-space)+1rem)] right-4 z-40 flex w-[min(92vw,360px)] flex-col gap-2 max-md:right-[4vw]" aria-live="polite">
          {toasts.map((n) => {
            // Une réponse garde sa couleur (verte, rouge ou grise) ; les autres urgentes sont sur fond sombre.
            const dark = n.urgent && !n.tone;
            return (
              <div key={n.id} data-tone={n.tone} className={`rounded-xl px-4 py-3 text-sm shadow-xl ring-1 ${n.tone ? TONE[n.tone].toast : dark ? "bg-brand text-on-brand ring-black/20" : "bg-white text-slate-900 ring-black/10"}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{n.title}</p>
                  <button type="button" onClick={() => dismiss(n.id)} aria-label="Fermer" className={`-mr-1 -mt-0.5 rounded p-0.5 ${dark ? "text-on-brand/70 hover:bg-white/10" : "text-slate-400 hover:bg-black/5"}`}>
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
                {n.body && <p className={n.tone ? TONE[n.tone].body : dark ? "text-on-brand/75" : "text-slate-600"}>{n.body}</p>}
                {n.href && (
                  <Link
                    href={n.href}
                    onClick={() => dismiss(n.id)}
                    className={`mt-2 inline-block rounded-lg px-3 py-1.5 text-xs font-semibold ${dark ? "bg-on-brand text-brand hover:opacity-90" : "bg-brand text-on-brand hover:bg-brand-strong"}`}
                  >
                    Y aller →
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
