"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Sync = { status: string; changed: boolean; replies: number; sent: number; bounces: number; details: string[] };

/**
 * Surveille la boîte Gmail en arrière-plan (à l'ouverture d'une page, au retour sur l'onglet, toutes les 5 minutes) :
 * réponses des prospects, mails envoyés, mails rejetés. Affiche une pastille discrète quand il y a du nouveau.
 */
export function MailboxSyncer() {
  const router = useRouter();
  const [notice, setNotice] = useState<Sync | null>(null);

  useEffect(() => {
    let last = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const run = (force: boolean) => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < (force ? 30_000 : 60_000)) return;
      last = now;
      fetch("/api/mail/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ force }) })
        .then((res) => (res.ok ? (res.json() as Promise<Sync>) : null))
        .then((r) => {
          if (!r?.changed) return;
          router.refresh();
          if (r.replies + r.bounces > 0) {
            setNotice(r);
            clearTimeout(timeout);
            timeout = setTimeout(() => setNotice(null), 15_000);
          }
        })
        .catch(() => {});
    };
    run(false);
    const onFocus = () => run(true);
    window.addEventListener("focus", onFocus);
    const timer = setInterval(() => run(false), 5 * 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
      clearTimeout(timeout);
    };
  }, [router]);

  if (!notice) return null;
  return (
    <div className="fixed bottom-[calc(var(--rail-space)+1rem)] right-4 z-50 max-w-[calc(100vw-2rem)] sm:max-w-sm rounded-xl border border-emerald-300 bg-white p-3 shadow-lg text-sm flex flex-col gap-1.5">
      <p className="font-semibold text-emerald-800">
        {notice.replies > 0 ? `${notice.replies} réponse${notice.replies > 1 ? "s" : ""} de prospect${notice.replies > 1 ? "s" : ""}` : "Mail rejeté détecté"}
      </p>
      <ul className="text-slate-600 text-xs list-disc pl-4">
        {notice.details.slice(0, 4).map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        {notice.replies > 0 && (
          <Link href="/prospecter?canal=EMAIL" onClick={() => setNotice(null)} className="font-semibold text-blue-800 hover:underline">
            Répondre →
          </Link>
        )}
        <button type="button" onClick={() => setNotice(null)} className="text-slate-500 hover:underline">
          Fermer
        </button>
      </div>
    </div>
  );
}
