"use client";

import { useState, useTransition } from "react";
import { sendWeekReport } from "@/app/actions";
import { btn, field } from "@/lib/ui";
import { errorText } from "@/lib/format";

/** Envoi du compte rendu en PDF (adresse modifiable) ; le résultat s'affiche sans quitter la page. */
export function SendReportForm({ week, to }: { week: string; to: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      action={(fd) =>
        start(async () => {
          setMsg(null);
          try {
            await sendWeekReport(week, fd);
            setMsg({ ok: true, text: `Envoyé à ${fd.get("to")}` });
          } catch (e) {
            setMsg({ ok: false, text: errorText(e, "Envoi impossible") });
          }
        })
      }
    >
      <input name="to" type="email" required defaultValue={to} aria-label="Destinataire" className={`${field} w-64`} />
      <button className={btn("primary", "sm")} disabled={pending} data-testid="report-send">
        {pending ? "Envoi…" : "Envoyer le PDF"}
      </button>
      {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
    </form>
  );
}
