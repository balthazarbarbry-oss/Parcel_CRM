"use client";

import Link from "next/link";
import { useState, useTransition, type RefObject } from "react";
import { format } from "date-fns";
import { recordCompanyOutcome, recordStageOutcome, undoProspectAction } from "@/app/actions";
import { OUTCOMES, type Channel, type OutcomeDef, type UndoToken } from "@/lib/outcomes";
import { stageOutcomesFor } from "@/lib/stagePlaybook";
import type { PipelineStatus } from "@/generated/prisma";
import { Kbd } from "@/components/Kbd";

const TONE: Record<OutcomeDef["tone"], string> = {
  positive: "border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
  neutral: "border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
  info: "border-blue-400 bg-blue-50 text-blue-900 hover:bg-blue-100",
  waiting: "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200",
  warning: "border-amber-300 bg-amber-50 text-slate-900 hover:bg-amber-100",
  negative: "border-red-300 bg-red-50 text-red-800 hover:bg-red-100",
};
const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";

/** Boutons de résultat d'une action de prospection (mêmes réponses que le cockpit, propres à chaque canal). */
export function OutcomeGrid({
  outcomes,
  active,
  googleReady,
  withKeys = true,
  onChoose,
}: {
  outcomes: OutcomeDef[];
  active: OutcomeDef | null;
  googleReady: boolean;
  withKeys?: boolean;
  onChoose: (def: OutcomeDef) => void;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {outcomes.map((o, i) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChoose(o)}
          className={`flex items-center justify-between gap-3 rounded-lg border-2 px-3.5 py-2.5 text-left transition-colors ${TONE[o.tone]} ${
            active?.key === o.key ? "ring-2 ring-offset-1 ring-blue-500" : ""
          }`}
        >
          <span className="flex flex-col">
            <span className="font-semibold">{o.label}</span>
            <span className="text-xs text-slate-500">{o.input === "demo" && googleReady ? "Démo + invitation Google Meet" : o.hint}</span>
          </span>
          {withKeys && <Kbd>{i + 1}</Kbd>}
        </button>
      ))}
    </div>
  );
}

/** Formulaire complémentaire d'un résultat : date de démo (+ invitation Meet), date de rappel ou raison du refus. */
export function OutcomeForm({
  def,
  now,
  email,
  googleReady,
  note,
  onNoteChange,
  onSubmit,
  onCancel,
  onMeetNow,
  formRef,
  withKeys = true,
}: {
  def: OutcomeDef;
  now: number;
  email: string | null;
  googleReady: boolean;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  onMeetNow?: (form: FormData) => void;
  formRef?: RefObject<HTMLFormElement | null>;
  withKeys?: boolean;
}) {
  const defaultDate = format(new Date(now + (def.input === "demo" ? 2 : 1) * 86400000), "yyyy-MM-dd");
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(new FormData(e.currentTarget));
      }}
      className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 flex flex-col gap-3"
    >
      <p className="font-semibold text-blue-950">
        {def.input === "demo"
          ? "Planifier la démo"
          : def.input === "callback"
            ? def.key.startsWith("ST_")
              ? "Pour quelle date ?"
              : "Quand rappeler ?"
            : def.key.startsWith("ST_")
              ? "Pourquoi ?"
              : "Pourquoi pas intéressé ?"}
      </p>
      {(def.input === "demo" || def.input === "callback") && (
        <div className="flex items-center gap-2 flex-wrap">
          <input type="date" name="date" required autoFocus defaultValue={defaultDate} className={field} />
          <input type="time" name="time" required defaultValue="10:00" className={field} />
          {def.input === "demo" && (
            <select name="minutes" defaultValue="30" className={field} aria-label="Durée">
              <option value="30">30 min</option>
              <option value="45">45 min</option>
              <option value="60">1 h</option>
            </select>
          )}
        </div>
      )}
      {def.input === "demo" && (
        <>
          <input name="email" type="email" defaultValue={email ?? ""} placeholder="Email du prospect (pour l'invitation)" className={field} />
          {googleReady ? (
            <div className="flex items-center gap-3 flex-wrap text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="meet" defaultChecked />
                Créer l&apos;événement Google Agenda avec Google Meet et envoyer l&apos;invitation
              </label>
              {onMeetNow && (
                <button
                  type="button"
                  onClick={(e) => onMeetNow(new FormData(e.currentTarget.form ?? undefined))}
                  className="rounded-md border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-50"
                >
                  Réunion Meet maintenant
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-600">
              <Link href="/calendar" className="text-blue-800 underline">Connecte Google Agenda</Link> pour envoyer automatiquement
              l&apos;invitation Google Meet au prospect.
            </p>
          )}
        </>
      )}
      {def.input === "reason" && (
        <textarea
          autoFocus
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          rows={2}
          placeholder="Raison (optionnel) : déjà équipé, pas le budget…"
          className={field}
        />
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">
          Valider {withKeys && <span className="opacity-60 font-normal">⌘↵</span>}
        </button>
        <button type="button" onClick={onCancel} className="text-sm text-slate-600 hover:underline">
          Annuler {withKeys && <span className="opacity-60">Échap</span>}
        </button>
      </div>
    </form>
  );
}

/** Résultat de prospection enregistré depuis la fiche client : mêmes réponses et même automatisation que le cockpit. */
export function OutcomePicker({
  companyId,
  channel,
  email,
  googleReady,
  status,
}: {
  companyId: string;
  channel: Channel;
  email: string | null;
  googleReady: boolean;
  /** Étape de la pipeline : après la prospection, les résultats proposés (et leurs effets) sont ceux de l'étape. */
  status?: PipelineStatus;
}) {
  const stageDefs = status ? stageOutcomesFor(status, channel) : [];
  const outcomes: OutcomeDef[] = stageDefs.length ? stageDefs : OUTCOMES[channel];
  const record = stageDefs.length ? recordStageOutcome : recordCompanyOutcome;
  const [active, setActive] = useState<OutcomeDef | null>(null);
  const [note, setNote] = useState("");
  const [now] = useState(() => Date.now());
  const [result, setResult] = useState<{ ok: boolean; text: string; undo?: UndoToken; meetLink?: string | null } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(def: OutcomeDef, form?: FormData) {
    const fd = form ?? new FormData();
    fd.set("note", note);
    setActive(null);
    setResult(null);
    startTransition(async () => {
      try {
        const r = await record(companyId, channel, def.key, fd);
        if (r.meetLink) navigator.clipboard?.writeText(r.meetLink).catch(() => {});
        setNote("");
        setResult({ ok: true, text: r.summary, undo: r.undo, meetLink: r.meetLink });
      } catch (e) {
        setResult({ ok: false, text: e instanceof Error ? e.message : "Échec de l'enregistrement" });
      }
    });
  }

  function undo() {
    const token = result?.undo;
    if (!token) return;
    startTransition(async () => {
      try {
        await undoProspectAction(token);
        setResult({ ok: true, text: "Action annulée : tout est revenu comme avant" });
      } catch (e) {
        setResult({ ok: false, text: e instanceof Error ? e.message : "Échec de l'annulation" });
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Résultat</span>
      <OutcomeGrid
        outcomes={outcomes}
        active={active}
        googleReady={googleReady}
        withKeys={false}
        onChoose={(def) => (def.input ? setActive(def) : submit(def))}
      />
      {active && (
        <OutcomeForm
          def={active}
          now={now}
          email={email}
          googleReady={googleReady}
          note={note}
          onNoteChange={setNote}
          onSubmit={(fd) => submit(active, fd)}
          onCancel={() => setActive(null)}
          withKeys={false}
        />
      )}
      {active?.input !== "reason" && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="Note (optionnelle) — ajoutée à l'historique avec le résultat"
          className="rounded-lg border border-black/15 px-3 py-2 text-sm"
        />
      )}
      {pending && <p className="text-sm text-slate-500">Enregistrement…</p>}
      {result && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-2 text-sm flex items-center gap-3 flex-wrap ${
            result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>
            {result.ok ? "✓ " : ""}
            {result.text}
          </span>
          {result.meetLink && (
            <a href={result.meetLink} target="_blank" rel="noopener noreferrer" className="underline font-semibold">
              Ouvrir le Meet
            </a>
          )}
          {result.undo && (
            <button type="button" onClick={undo} className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-semibold hover:bg-emerald-100">
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
