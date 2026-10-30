"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { startProspectSession } from "@/app/actions";
import type { Channel } from "@/lib/outcomes";

const LAUNCH: Record<Channel, string> = { CALL: "Lancer les appels", EMAIL: "Lancer les mails", LINKEDIN: "Lancer LinkedIn", WHATSAPP: "Lancer WhatsApp" };

export type ChannelChip = { channel: Channel | null; label: string; href: string; on: boolean; n: number };

const part = (on: boolean) => `px-4 py-2 font-semibold ${on ? "bg-brand text-on-brand" : "text-slate-700 hover:bg-slate-100"}`;

/**
 * Filtres par canal de la liste, chacun avec son bouton de lecture qui lance la prospection de la liste sur ce canal :
 * le cockpit s'ouvre sur ces entreprises seulement (session de prospection). Les canaux tournent en parallèle.
 */
export function LaunchListSession({ chips, ids }: { chips: ChannelChip[]; ids: Record<Channel, string[]> }) {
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
    <div className="flex flex-wrap items-center gap-2.5 text-base" data-testid="launch-list-session">
      {chips.map((c) => (
        <span key={c.label} className="inline-flex overflow-hidden rounded-full border border-black/10 bg-white">
          <Link href={c.href} className={part(c.on)}>
            {c.label} {c.n}
          </Link>
          {c.channel && (
            <button
              type="button"
              disabled={pending || !ids[c.channel].length}
              onClick={() => launch(c.channel!)}
              data-channel={c.channel}
              aria-label={`${LAUNCH[c.channel]} (${ids[c.channel].length})`}
              title={`${LAUNCH[c.channel]} (${ids[c.channel].length})`}
              className="border-l border-black/10 px-3 text-blue-800 hover:bg-slate-100 disabled:opacity-30"
            >
              <Play aria-hidden className="h-4 w-4 fill-current" />
            </button>
          )}
        </span>
      ))}
      {error && <span className="font-medium text-red-700">{error}</span>}
    </div>
  );
}
