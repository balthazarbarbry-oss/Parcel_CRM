"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Reminder = { id: string; at: string; title: string; body: string; companyId: string | null };

export function ReminderWatcher() {
  const [items, setItems] = useState<Reminder[]>([]);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const notified = useRef<Set<string>>(new Set());
  const dismissed = useRef<Set<string>>(new Set());
  const [, force] = useState(0);

  useEffect(() => {
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    let stop = false;
    async function tick() {
      try {
        const data: Reminder[] = await fetch("/api/reminders", { cache: "no-store" }).then((r) => r.json());
        if (stop) return;
        setItems(data);
        for (const r of data) {
          if (!notified.current.has(r.id) && typeof Notification !== "undefined" && Notification.permission === "granted") {
            new Notification(`${r.title} à ${new Date(r.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`, { body: r.body });
          }
          notified.current.add(r.id);
        }
      } catch {}
    }
    tick();
    const timer = setInterval(tick, 60000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  const visible = items.filter((i) => !dismissed.current.has(i.id));
  if (!visible.length && permission !== "default") return null;

  return (
    <div className="fixed bottom-4 right-4 z-30 flex flex-col gap-2 max-w-sm">
      {permission === "default" && (
        <button
          className="rounded-lg bg-white border border-black/15 shadow-lg px-4 py-3 text-sm text-left hover:bg-slate-50"
          onClick={async () => setPermission(await Notification.requestPermission())}
        >
          🔔 Activer les rappels de calls de démo (notifications)
        </button>
      )}
      {visible.map((r) => (
        <div key={r.id} className="rounded-lg bg-blue-950 text-white shadow-lg px-4 py-3 text-sm">
          <div className="font-medium">
            {r.title} · {new Date(r.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
          </div>
          {r.body && <div className="text-blue-200">{r.body}</div>}
          <div className="flex gap-3 mt-2 text-xs">
            {r.companyId && <Link href={`/companies/${r.companyId}`} className="underline">Ouvrir la fiche</Link>}
            <button
              className="text-blue-200 hover:text-white"
              onClick={() => {
                dismissed.current.add(r.id);
                force((n) => n + 1);
              }}
            >
              Masquer
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
