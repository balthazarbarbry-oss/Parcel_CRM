"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startProspectSession } from "@/app/actions";
import type { Channel } from "@/lib/outcomes";

const CHANNELS: { channel: Channel; label: string; className: string }[] = [
  { channel: "CALL", label: "📞 Lancer les appels", className: "bg-violet-600 text-white hover:bg-violet-700" },
  { channel: "EMAIL", label: "✉ Lancer les mails", className: "bg-red-600 text-white hover:bg-red-700" },
  { channel: "LINKEDIN", label: "in Lancer LinkedIn", className: "bg-blue-950 text-white hover:bg-blue-900" },
  { channel: "WHATSAPP", label: "🟢 Lancer WhatsApp", className: "bg-green-600 text-white hover:bg-green-700" },
];

/** Lance la prospection de la liste canal par canal : le cockpit s'ouvre sur ces entreprises seulement (session de prospection). */
export function LaunchListSession({ ids }: { ids: Record<Channel, string[]> }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function launch(channel: Channel) {
    setError(null);
    start(async () => {
      try {
        const r = await startProspectSession({ ids: ids[channel] }, channel, { claim: true });
        if (!r.ok) return setError(r.error);
        router.push(`/prospecter?canal=${r.channel}&session=${r.sessionId}`);
      } catch {
        setError("Échec : lancement de la prospection");
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="launch-list-session">
      {CHANNELS.map((c) => (
        <button
          key={c.channel}
          type="button"
          disabled={pending || !ids[c.channel].length}
          onClick={() => launch(c.channel)}
          data-channel={c.channel}
          className={`inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-semibold shadow-sm transition-colors disabled:opacity-40 ${c.className}`}
        >
          {c.label} ({ids[c.channel].length})
        </button>
      ))}
      {error && <span className="text-sm font-medium text-red-700">{error}</span>}
    </div>
  );
}
