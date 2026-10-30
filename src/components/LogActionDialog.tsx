"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { OutcomePicker } from "@/components/OutcomePicker";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import type { Channel } from "@/lib/outcomes";
import type { PipelineStatus } from "@/generated/prisma";

const CHANNELS: { key: Channel; label: string; icon: React.ReactNode; on: string }[] = [
  { key: "CALL", label: "Un appel", icon: <PhoneIcon />, on: "bg-violet-600 text-white border-violet-600" },
  { key: "EMAIL", label: "Un mail", icon: <MailIcon />, on: "bg-red-600 text-white border-red-600" },
  { key: "LINKEDIN", label: "LinkedIn", icon: <LinkedinIcon />, on: "bg-sky-700 text-white border-sky-700" },
  { key: "WHATSAPP", label: "WhatsApp", icon: <WhatsappIcon />, on: "bg-green-600 text-white border-green-600" },
];

/**
 * « J'ai fait… » : noter en deux clics une action faite hors du CRM (appel passé depuis son téléphone, mail envoyé depuis Gmail, message
 * LinkedIn ou WhatsApp). Même résultat, même suite et même automatisation que le cockpit : la tâche prévue est clôturée, les relances suivent.
 */
export function LogActionDialog({
  companyId,
  companyName,
  status,
  tier,
  contacts,
  defaultContactId,
  googleReady,
  onClose,
}: {
  companyId: string;
  companyName: string;
  status: PipelineStatus;
  tier?: string | null;
  contacts: { id: string; name: string; email: string | null }[];
  defaultContactId: string | null;
  googleReady: boolean;
  onClose: () => void;
}) {
  const [channel, setChannel] = useState<Channel>("EMAIL");
  const [contactId, setContactId] = useState<string | null>(defaultContactId);
  const contact = contacts.find((c) => c.id === contactId) ?? null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector('[role="dialog"][aria-modal="true"] form') && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Noter une action faite" className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 rounded-t-xl border-b border-emerald-200 bg-emerald-50 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-emerald-950">J&apos;ai fait… · {companyName}</h2>
            <p className="text-sm text-emerald-900/80">Note ce que tu viens de faire : la suite et les relances se planifient toutes seules.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/5">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            {CHANNELS.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={channel === c.key}
                onClick={() => setChannel(c.key)}
                className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                  channel === c.key ? c.on : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {c.icon}
                {c.label}
              </button>
            ))}
            {contacts.length > 1 && (
              <label className="ml-auto flex items-center gap-2 text-sm">
                <span className="text-slate-500">Avec</span>
                <select value={contactId ?? ""} onChange={(e) => setContactId(e.target.value || null)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <OutcomePicker key={`${channel}-${contactId}`} companyId={companyId} channel={channel} email={contact?.email ?? null} googleReady={googleReady} status={status} tier={tier} contactId={contactId} />
        </div>
      </div>
    </div>,
    document.body
  );
}
