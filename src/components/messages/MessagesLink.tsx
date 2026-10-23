"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";

const POLL_MS = 20_000;

/** Icône Messages de la barre du haut, avec le nombre de messages non lus (mis à jour toutes les 20 s et au retour sur l'onglet). */
export function MessagesLink({ className }: { className: string }) {
  const [unread, setUnread] = useState(0);
  const pathname = usePathname();
  const onPage = pathname.startsWith("/messages");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/messages/unread", { cache: "no-store" });
        if (res.ok && alive) setUnread(((await res.json()) as { total: number }).total ?? 0);
      } catch {}
    };
    const first = setTimeout(tick, onPage ? 1500 : 800);
    const timer = setInterval(tick, POLL_MS);
    const onVis = () => tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [onPage]);

  return (
    <Link href="/messages" title="Messages" aria-label={unread ? `Messages : ${unread} non lu(s)` : "Messages"} className={`relative ${className} ${onPage ? "bg-slate-100 text-slate-900" : ""}`}>
      <MessageCircle aria-hidden className="h-5 w-5" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-500 px-1 text-xs font-bold text-white tabular-nums">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
