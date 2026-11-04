"use client";

import { useState, useTransition } from "react";
import { connectCalendlyAction, disconnectCalendlyAction } from "@/app/actions";

/** Gestion › Cycle de vente : brancher Calendly (jeton d'accès personnel, jamais réaffiché) ou le débrancher. */
export function CalendlyConnect({ connected }: { connected: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-col gap-2 border-t border-slate-200 pt-4" data-testid="calendly-connect">
      <h3 className="font-medium">Calendly</h3>
      <p className="text-sm text-slate-600">
        Quand un prospect réserve avec ton lien Calendly, la démo se crée toute seule au nom du commercial (même adresse mail que dans le CRM), la fiche passe en
        « Call de démo planifié », la prospection prévue s&apos;arrête et l&apos;historique dit quel mail a précédé. Annulation : la démo est annulée et un appel
        « reprogrammer » est posé. Webhooks Calendly : forfait Standard ou plus.
      </p>
      {connected ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">Branché</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => { await disconnectCalendlyAction(); setMsg({ ok: true, text: "Calendly débranché." }); })}
            className="text-red-700 hover:underline"
          >
            Débrancher
          </button>
        </div>
      ) : (
        <form
          action={(fd) => start(async () => setMsg(await connectCalendlyAction(fd).then((r) => ({ ok: r.ok, text: r.message }))))}
          className="flex flex-wrap items-center gap-2"
        >
          <input name="token" type="password" autoComplete="off" required placeholder="Jeton d'accès personnel Calendly" className="min-w-[18rem] flex-1 rounded-md border border-black/15 px-3 py-2 text-sm" />
          <button disabled={pending} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
            {pending ? "Branchement…" : "Brancher Calendly"}
          </button>
        </form>
      )}
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
