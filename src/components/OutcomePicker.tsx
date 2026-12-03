"use client";

import { BookedWeekField } from "@/components/BookedWeekField";
import Link from "next/link";
import { useEffect, useState, useTransition, type RefObject } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { DateField, DatePresetChips, TimeInput } from "@/components/DateFields";
import { localDay, localWorkday } from "@/lib/dates";
import { recordCompanyOutcome, recordStageOutcome, undoProspectAction } from "@/app/actions";
import { OUTCOMES, REFUSAL_REASONS, type Channel, type NextStep, type OutcomeDef, type UndoToken } from "@/lib/outcomes";
import { NextStepsBar, defaultStep, serializeSteps } from "@/components/NextSteps";
import { stageOutcomesFor } from "@/lib/stagePlaybook";
import { DOCS_TEMPLATE_ID } from "@/lib/stageTemplates";
import type { PipelineStatus } from "@/generated/prisma";
import { errorText } from "@/lib/format";

/**
 * Boutons de résultat : fond teinté, texte et contour de la couleur de la famille (sobre, et lisible en mode nuit), geste en haut,
 * libellé en gras centré, petite indication dessous. Chaque famille garde sa couleur et son geste :
 * jaune ↓ (à refaire plus tard), vert → (ça avance), rouge ✕ (refus), gris ↷ (en attente / à la date choisie), bleu → (envoyé),
 * gris foncé ⊘ (numéro, adresse ou profil inutilisable), orange ‖ (discussion en cours : prospection en pause).
 */
type ToneStyle = { box: string; icon: "down" | "right" | "cross" | "curve" | "ban" | "pause" };
const TONE: Record<OutcomeDef["tone"], ToneStyle> = {
  warning: { box: "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-300 hover:bg-amber-100", icon: "down" },
  positive: { box: "bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-100", icon: "right" },
  negative: { box: "bg-red-50 text-red-900 ring-1 ring-inset ring-red-300 hover:bg-red-100", icon: "cross" },
  waiting: { box: "bg-slate-50 text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-100", icon: "curve" },
  neutral: { box: "bg-slate-50 text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-100", icon: "curve" },
  progress: { box: "bg-orange-100 text-orange-900 ring-1 ring-inset ring-orange-400 hover:bg-orange-200", icon: "pause" },
  info: { box: "bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-300 hover:bg-blue-100", icon: "right" },
  dark: { box: "bg-slate-100 text-slate-900 ring-1 ring-inset ring-slate-400 hover:bg-slate-200", icon: "ban" },
};
/** Version douce (cockpit, sous le message) : boutons en verre clair, seule l'icône porte la couleur du résultat. */
const SOFT_ICON: Record<OutcomeDef["tone"], string> = {
  warning: "text-amber-600",
  positive: "text-emerald-600",
  negative: "text-red-600",
  waiting: "text-slate-500",
  neutral: "text-slate-500",
  progress: "text-orange-600",
  info: "text-blue-600",
  dark: "text-slate-700",
};
const SOFT_BOX = "bg-white text-slate-800 font-semibold ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:ring-slate-300";

function ToneIcon({ kind }: { kind: ToneStyle["icon"] }) {
  const path =
    kind === "down" ? "M12 4v15m0 0-6-6m6 6 6-6" : kind === "right" ? "M4 12h15m0 0-6-6m6 6-6 6" : kind === "cross" ? "M6 6l12 12M18 6 6 18" : kind === "ban" ? "M5.6 5.6l12.8 12.8" : kind === "pause" ? "M9 5v14M15 5v14" : "M4 18c0-7 4-10 10-10h5m0 0-4-4m4 4-4 4";
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden>
      {kind === "ban" && <circle cx="12" cy="12" r="9" />}
      <path d={path} />
    </svg>
  );
}

const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

/** Boutons de résultat d'une action de prospection (mêmes réponses que le cockpit, propres à chaque canal). */
export function OutcomeGrid({
  outcomes,
  active,
  googleReady,
  columns = 2,
  singleRow = false,
  compact = false,
  soft = false,
  onChoose,
}: {
  outcomes: OutcomeDef[];
  active: OutcomeDef | null;
  googleReady: boolean;
  /** Nombre de colonnes sur écran large (3 dans le cockpit, où la place ne manque pas). */
  columns?: 2 | 3;
  /** Tous les résultats sur une seule ligne (écran large) : une colonne par résultat. */
  singleRow?: boolean;
  /** Boutons plus bas (cockpit, où les résultats restent à l'écran) : la phrase d'explication ne s'affiche que sur très grand écran (elle reste en infobulle). */
  compact?: boolean;
  /** Boutons clairs, couleur sur l'icône seulement (cockpit). */
  soft?: boolean;
  onChoose: (def: OutcomeDef) => void;
}) {
  return (
    <div
      className={`grid ${compact ? "grid-cols-3 gap-1.5 max-sm:flex max-sm:snap-x max-sm:overflow-x-auto max-sm:[scrollbar-width:none] sm:gap-2" : "grid-cols-2 gap-2"} ${singleRow ? "sm:grid-cols-3 xl:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]" : columns === 3 ? "sm:grid-cols-3" : ""}`}
      style={singleRow ? ({ "--cols": outcomes.length } as React.CSSProperties) : undefined}
    >
      {outcomes.map((o) => {
        const t = TONE[o.tone];
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onChoose(o)}
            title={o.hint}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl text-center transition-colors ${soft ? "" : "font-bold"} ${compact ? `px-1.5 py-1.5 text-xs max-sm:w-[6.75rem] max-sm:shrink-0 max-sm:snap-start sm:px-2 sm:py-2 ${soft ? "sm:text-sm" : "sm:text-base"}` : "px-3 py-3"} ${soft ? SOFT_BOX : t.box} ${
              active?.key === o.key ? "ring-2 ring-offset-2 ring-blue-500" : ""
            }`}
          >
            <span className={soft ? SOFT_ICON[o.tone] : undefined}>
              <ToneIcon kind={t.icon} />
            </span>
            <span className="leading-tight">{o.label}</span>
            <span className={`${compact ? "hidden 2xl:block" : ""} line-clamp-3 text-xs font-medium leading-tight opacity-80`} title={o.hint}>{o.input === "demo" && googleReady ? "Démo + invitation Google Meet" : o.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Pop-up « Reprogrammer l'appel » : raccourcis de date et d'heure, date exacte, note. */
function CallbackDialog({
  def,
  note,
  onNoteChange,
  onSubmit,
  onCancel,
  formRef,
}: {
  def: OutcomeDef;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  formRef?: RefObject<HTMLFormElement | null>;
}) {
  // Les dates sont celles d'aujourd'hui au moment où le pop-up s'ouvre (pas celles du chargement de la page).
  // Par défaut, le prochain jour ouvré (un vendredi, « rappeler demain » tombe lundi).
  const [date, setDate] = useState(() => localWorkday(1));
  const [time, setTime] = useState("10:00");
  const [preset, setPreset] = useState<string | null>(() => (localWorkday(1) === localDay(1) ? "tomorrow" : null));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const isCall = def.key === "CALLBACK";
  const nextContact = def.key.startsWith("ST_TEST_") || def.key === "ST_DEMO_DONE";
  const title = isCall ? "Reprogrammer l'appel" : def.key === "LATER" || def.key === "PAUSED" || def.key === "ST_DEMO_LATER" || def.key === "ST_NO_SHOW" ? "Quand recontacter ?" : nextContact ? "Prochain contact : quand ?" : "Pour quelle date ?";
  const timePresets = ["09:00", "10:00", "11:00", "14:00", "16:00"];
  const chosen = new Date(`${date}T${time || "10:00"}`);
  const valid = !Number.isNaN(chosen.getTime());
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${on ? "border-slate-700 bg-slate-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
        className="w-full max-w-md rounded-xl bg-white shadow-2xl"
      >
        <div className="rounded-t-xl border-b border-slate-200 bg-slate-100 px-6 py-4">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-600">{isCall ? "L'appel sera dans ta file du jour choisi, et dans ton agenda." : "La tâche sera dans ta file du jour choisi, et dans ton agenda."}</p>
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          <DatePresetChips
            active={preset}
            onPick={(day, key) => {
              setDate(day);
              setPreset(key);
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Jour</span>
              <input
                type="date"
                name="date"
                required
                autoFocus
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setPreset(null);
                }}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Heure</span>
              <input type="time" name="time" required value={time} onChange={(e) => setTime(e.target.value)} className={field} />
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {timePresets.map((t) => (
              <button key={t} type="button" onClick={() => setTime(t)} className={chip(time === t)}>
                {t.replace(":00", " h")}
              </button>
            ))}
          </div>
          {valid && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 first-letter:uppercase">
              {format(chosen, "EEEE d MMMM", { locale: fr })} à {format(chosen, "HH:mm")}
            </p>
          )}
          <textarea value={note} onChange={(e) => onNoteChange(e.target.value)} rows={2} placeholder="Note (optionnelle) : ce qu'il faut lui dire, l'interlocuteur…" className={field} />
          <div className="flex items-center gap-3">
            <button type="submit" className="rounded-lg bg-slate-800 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-900">
              {isCall ? "Reprogrammer l'appel" : "Valider"}
            </button>
            <button type="button" onClick={onCancel} className="text-sm text-slate-600 hover:underline">
              Annuler <span className="opacity-60">Échap</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}

/** Champs de la démo : date, heure, durée, email du prospect, agenda Google (avec Meet) et invitation. */
function DemoFields({ email, googleReady, onMeetNow }: { email: string | null; googleReady: boolean; onMeetNow?: (form: FormData) => void }) {
  const [agenda, setAgenda] = useState(true);
  const [invite, setInvite] = useState(true);
  // Démo acceptée sans date précise : ni date, ni agenda ; elle se date ensuite (Clients › « Call de démo à dater »).
  const [tbd, setTbd] = useState(false);
  return (
    <>
      {!tbd && (
        <div className="flex items-center gap-2 flex-wrap">
          <DateField name="date" required autoFocus offsetDays={2} workday className={field} />
          <TimeInput name="time" required defaultValue="10:00" className={field} />
          <select name="minutes" defaultValue="30" className={field} aria-label="Durée">
            <option value="30">30 min</option>
            <option value="45">45 min</option>
            <option value="60">1 h</option>
          </select>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="dateTbd" checked={tbd} onChange={(e) => setTbd(e.target.checked)} data-testid="demo-date-tbd" />
        Date pas encore définie
      </label>
      <input name="email" type="email" defaultValue={email ?? ""} placeholder="Email du prospect (pour l'invitation)" className={field} />
      <BookedWeekField />
      {tbd ? null : googleReady ? (
        <div className="flex flex-col gap-2 text-sm">
          <input type="hidden" name="agendaForm" value="1" />
          <label className="flex items-center gap-2">
            <input type="checkbox" name="agenda" checked={agenda} onChange={(e) => setAgenda(e.target.checked)} />
            Ajouter à mon agenda Google (avec un lien Google Meet)
          </label>
          <label className={`flex items-center gap-2 ${agenda ? "" : "opacity-50"}`}>
            <input type="checkbox" name="invite" checked={agenda && invite} disabled={!agenda} onChange={(e) => setInvite(e.target.checked)} />
            Envoyer l&apos;invitation au prospect par email
          </label>
          {onMeetNow && (
            <button
              type="button"
              onClick={(e) => onMeetNow(new FormData(e.currentTarget.form ?? undefined))}
              className="self-start rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-50"
            >
              Réunion Meet maintenant
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          <Link href="/calendar" className="text-blue-800 underline">Connecte Google Agenda</Link> pour ajouter la démo à ton agenda et envoyer
          l&apos;invitation Google Meet au prospect.
        </p>
      )}
    </>
  );
}

/**
 * Pop-up « Intéressé » après un appel : planifier une démo (Google Meet) ou envoyer la documentation par mail.
 * Pour la documentation : une tâche mail du jour (brouillon Gmail préparé tout de suite) et un rappel d'appel quelques jours après.
 */
function InterestedDialog({
  email,
  googleReady,
  note,
  onNoteChange,
  onSubmit,
  onCancel,
  onMeetNow,
  formRef,
  docsDraft,
}: {
  email: string | null;
  googleReady: boolean;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  onMeetNow?: (form: FormData) => void;
  formRef?: RefObject<HTMLFormElement | null>;
  docsDraft?: { companyId: string; contactId: string | null };
}) {
  const [choice, setChoice] = useState<"demo" | "docs" | "later" | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, busy]);

  async function sendDocs(form: HTMLFormElement | null) {
    const fd = new FormData(form ?? undefined);
    fd.set("next", "docs");
    let notes = note.trim();
    if (docsDraft) {
      // Fenêtre ouverte tout de suite (clic de l'utilisateur) pour ne pas être bloquée pendant la création du brouillon.
      const popup = window.open("about:blank", "_blank");
      setBusy(true);
      try {
        const res = await fetch("/api/mail/draft", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ companyId: docsDraft.companyId, contactId: docsDraft.contactId, templateId: DOCS_TEMPLATE_ID, thread: false }),
        });
        const r = (await res.json()) as { ok: boolean; error?: string; url?: string; missing?: string[] };
        if (!r.ok || !r.url) throw new Error(r.error ?? "Brouillon impossible");
        if (popup) popup.location.href = r.url;
        else window.open(r.url, "_blank");
        notes = [notes, `Brouillon de documentation créé${r.missing?.length ? ` (à compléter : ${r.missing.join(", ")})` : ""}`].filter(Boolean).join(" — ");
      } catch {
        popup?.close();
        notes = [notes, "Brouillon de documentation non créé : la tâche mail est dans ta file"].filter(Boolean).join(" — ");
      }
    }
    fd.set("note", notes);
    onSubmit(fd);
  }

  const card = "flex flex-col items-start gap-1 rounded-xl border-2 p-4 text-left transition-colors disabled:opacity-60";
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-label="Intéressé : la suite"
        onSubmit={(e) => {
          e.preventDefault();
          if (choice === "demo") onSubmit(new FormData(e.currentTarget));
        }}
        className="w-full max-w-lg rounded-xl bg-white shadow-2xl"
      >
        <div className="rounded-t-xl border-b border-emerald-200 bg-emerald-50 px-6 py-4">
          <h2 className="text-lg font-bold text-emerald-950">Intéressé : quelle suite ?</h2>
          <p className="text-sm text-emerald-900/80">Choisis ce qu&apos;il a demandé.</p>
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => setChoice("demo")}
              className={`${card} ${choice === "demo" ? "border-sky-500 bg-sky-50" : "border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/50"}`}
            >
              <span className="text-base font-bold text-slate-900">Démo Google Meet</span>
              <span className="text-xs text-slate-600">Choisir la date : invitation Google Meet, statut « Call de démo planifié ».</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => (choice === "docs" ? sendDocs(formRef?.current ?? null) : setChoice("docs"))}
              className={`${card} ${choice === "docs" ? "border-red-400 bg-red-50" : "border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/50"}`}
            >
              <span className="text-base font-bold text-slate-900">Documentation par mail</span>
              <span className="text-xs text-slate-600">Mail d&apos;envoi de la documentation (brouillon prêt), « En attente » et rappel dans 4 jours.</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setChoice("later")}
              className={`${card} ${choice === "later" ? "border-amber-400 bg-amber-50" : "border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50/50"}`}
            >
              <span className="text-base font-bold text-slate-900">Pas encore de date</span>
              <span className="text-xs text-slate-600">« En attente » 4 jours (les autres canaux s&apos;arrêtent), puis relance pour caler la démo.</span>
            </button>
          </div>

          {choice === "later" && (
            <div className="flex flex-col gap-3 rounded-xl border-2 border-amber-200 bg-amber-50/60 p-4">
              <p className="font-semibold text-amber-950">Intéressé, démo à caler</p>
              <textarea value={note} onChange={(e) => onNoteChange(e.target.value)} rows={2} placeholder="Note (optionnelle) : ce qu'il attend, quand le rappeler…" className={field} />
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const fd = new FormData(formRef?.current ?? undefined);
                    fd.set("next", "later");
                    fd.set("note", note.trim());
                    onSubmit(fd);
                  }}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  Passer « En attente »
                </button>
              </div>
            </div>
          )}

          {choice === "demo" && (
            <div className="flex flex-col gap-3 rounded-xl border-2 border-blue-200 bg-blue-50 p-4">
              <p className="font-semibold text-slate-900">Planifier la démo</p>
              <DemoFields email={email} googleReady={googleReady} onMeetNow={onMeetNow} />
              <textarea value={note} onChange={(e) => onNoteChange(e.target.value)} rows={2} placeholder="Note (optionnelle)" className={field} />
              <div className="flex items-center gap-3">
                <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
                  Valider la démo
                </button>
              </div>
            </div>
          )}

          {choice === "docs" && (
            <div className="flex flex-col gap-3 rounded-xl border-2 border-red-200 bg-red-50/60 p-4">
              <p className="font-semibold text-red-950">Envoyer la documentation</p>
              <p className="text-sm text-slate-700">
                Une tâche « envoyer la documentation » est créée pour aujourd&apos;hui{docsDraft ? ", avec le brouillon Gmail prêt (modèle « Documentation » ou, à défaut, celui du CRM ; renseigne [Lien documentation] dans Gestion › Mes variables)" : ""}. La fiche passe « En attente » et un rappel est planifié dans 4 jours.
              </p>
              <textarea value={note} onChange={(e) => onNoteChange(e.target.value)} rows={2} placeholder="Note (optionnelle)" className={field} />
              <div className="flex items-center gap-3">
                <button type="button" disabled={busy} onClick={() => sendDocs(formRef?.current ?? null)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                  {busy ? "Préparation du mail…" : "Valider et préparer le mail"}
                </button>
              </div>
            </div>
          )}

          <button type="button" disabled={busy} onClick={onCancel} className="self-start text-sm text-slate-600 hover:underline">
            Annuler <span className="opacity-60">Échap</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

/** Combinaisons de suites prêtes à l'emploi du pop-up « à suivre » : un clic, et c'est réglé. */
const FOLLOW_COMBOS: { key: string; title: string; text: string; steps: () => NextStep[] }[] = [
  {
    key: "mail-call",
    title: "Mail + rappel dans 3 jours",
    text: "Mail récap aujourd'hui, rappel à 10 h dans 3 jours",
    steps: () => [defaultStep("EMAIL"), { ...defaultStep("CALL"), date: localWorkday(3) }],
  },
  {
    key: "docs-call",
    title: "Doc + rappel dans 3 jours",
    text: "Documentation aujourd'hui, rappel à 10 h dans 3 jours",
    steps: () => [defaultStep("DOCS"), { ...defaultStep("CALL"), date: localWorkday(3) }],
  },
  { key: "call", title: "Rappel à heure précise", text: "Il t'a donné un créneau : choisis le jour et l'heure", steps: () => [defaultStep("CALL")] },
  {
    key: "later",
    title: "Le recontacter plus tard",
    text: "Pas le bon moment : rappel dans 2 semaines",
    steps: () => [{ ...defaultStep("CALL"), date: localWorkday(14), note: "Recontacter (pas le bon moment)" }],
  },
];

/**
 * Pop-up « à suivre » : il a décroché (ou répondu) sans que ce soit tranché. Les relances automatiques s'arrêtent et on choisit la suite :
 * une combinaison prête en un clic, ou sur mesure (plusieurs suites à la fois). Sans choix, un point est prévu dans 3 jours.
 */
function FollowDialog({
  def,
  note,
  onNoteChange,
  onSubmit,
  onCancel,
  formRef,
  initialSteps = [],
}: {
  def: OutcomeDef;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  formRef?: RefObject<HTMLFormElement | null>;
  initialSteps?: NextStep[];
}) {
  const [steps, setSteps] = useState<NextStep[]>(initialSteps);
  const [combo, setCombo] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${def.label} : la suite`}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          if (steps.length) fd.set("then", serializeSteps(steps));
          onSubmit(fd);
        }}
        className="w-full max-w-xl rounded-xl bg-white shadow-2xl"
      >
        <div className="rounded-t-xl border-b border-blue-200 bg-blue-50 px-6 py-4">
          <h2 className="text-lg font-bold text-slate-900">{def.label} : quelle suite ?</h2>
          <p className="text-sm text-blue-900/80">Les relances automatiques s&apos;arrêtent : c&apos;est toi qui donnes la suite.</p>
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="grid gap-2 sm:grid-cols-2">
            {FOLLOW_COMBOS.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setCombo(c.key);
                  setSteps(c.steps());
                }}
                className={`flex flex-col items-start gap-0.5 rounded-xl border-2 p-3 text-left transition-colors ${
                  combo === c.key ? "border-blue-600 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/50"
                }`}
              >
                <span className="text-sm font-bold text-slate-900">{c.title}</span>
                <span className="text-xs text-slate-600">{c.text}</span>
              </button>
            ))}
          </div>
          <NextStepsBar
            steps={steps}
            onChange={(next) => {
              setCombo(null);
              setSteps(next);
            }}
            label="Sur mesure"
            expanded
          />
          <textarea value={note} onChange={(e) => onNoteChange(e.target.value)} rows={2} placeholder="Ce qu'il a dit (ajouté à l'historique)" className={field} />
          <div className="flex items-center gap-3">
            <button type="submit" className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
              {steps.length ? "Valider la suite" : "Valider (point dans 3 jours)"}
            </button>
            <button type="button" onClick={onCancel} className="text-sm text-slate-600 hover:underline">
              Annuler <span className="opacity-60">Échap</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}

/** Formulaire complémentaire d'un résultat : date de démo (+ invitation Meet), date de rappel ou raison du refus. */
export function OutcomeForm({
  def,
  email,
  googleReady,
  note,
  onNoteChange,
  onSubmit,
  onCancel,
  onMeetNow,
  formRef,
  interestedChoices,
  nextSteps,
}: {
  def: OutcomeDef;
  email: string | null;
  googleReady: boolean;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  onMeetNow?: (form: FormData) => void;
  formRef?: RefObject<HTMLFormElement | null>;
  /** Appel : « Intéressé » ouvre un pop-up (démo Google Meet ou mail de documentation) ; donne l'entreprise et le contact du brouillon. */
  interestedChoices?: { companyId: string; contactId: string | null };
  /** Suites déjà cochées dans « Et ensuite » (reprises dans le pop-up « à suivre »). */
  nextSteps?: NextStep[];
}) {
  if (def.input === "next") {
    return <FollowDialog def={def} note={note} onNoteChange={onNoteChange} onSubmit={onSubmit} onCancel={onCancel} formRef={formRef} initialSteps={nextSteps} />;
  }
  // Reprogrammer un appel (ou un rappel d'étape) se fait dans un pop-up : la date choisie place l'action dans la file de ce jour-là.
  if (def.input === "callback") {
    return <CallbackDialog def={def} note={note} onNoteChange={onNoteChange} onSubmit={onSubmit} onCancel={onCancel} formRef={formRef} />;
  }
  if (def.input === "demo" && def.key === "INTERESTED" && interestedChoices) {
    return (
      <InterestedDialog
        email={email}
        googleReady={googleReady}
        note={note}
        onNoteChange={onNoteChange}
        onSubmit={onSubmit}
        onCancel={onCancel}
        onMeetNow={onMeetNow}
        formRef={formRef}
        docsDraft={interestedChoices}
      />
    );
  }
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        // Bouton de motif cliqué (« Déjà équipé »…) : sa valeur part avec le formulaire.
        onSubmit(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter));
      }}
      className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 flex flex-col gap-3"
    >
      <p className="font-semibold text-slate-900">
        {def.input === "demo" ? "Planifier la démo" : def.key.startsWith("ST_") ? "Pourquoi ?" : "Pourquoi pas intéressé ?"}
      </p>
      {def.input === "demo" && <DemoFields email={email} googleReady={googleReady} onMeetNow={onMeetNow} />}
      {def.key === "NOT_INTERESTED" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Motif" data-testid="refusal-reasons">
          {REFUSAL_REASONS.map((r) => (
            <button
              key={r.key}
              type="submit"
              name="reason"
              value={r.key}
              title={r.hint}
              className="flex flex-col items-start rounded-lg bg-white px-3 py-2 text-left text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 hover:bg-red-50 hover:ring-red-300"
            >
              {r.label}
              <span className="text-xs font-normal text-slate-500">{r.hint}</span>
            </button>
          ))}
        </div>
      )}
      {def.input === "reason" && (
        <textarea
          autoFocus={def.key !== "NOT_INTERESTED"}
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          rows={def.key === "NOT_INTERESTED" ? 1 : 2}
          placeholder={def.key === "NOT_INTERESTED" ? "Précision (optionnel), à écrire avant de cliquer le motif" : "Raison (optionnel) : déjà équipé, pas le budget…"}
          className={field}
        />
      )}
      <div className="flex items-center gap-3">
        {def.key !== "NOT_INTERESTED" && (
          <button type="submit" className="rounded-lg bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong">
            Valider
          </button>
        )}
        <button type="button" onClick={onCancel} className="text-sm text-slate-600 hover:underline">
          Annuler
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
  tier,
  contactId,
  onRecorded,
}: {
  companyId: string;
  channel: Channel;
  email: string | null;
  googleReady: boolean;
  /** Après un résultat bien enregistré (séance de cold call : on passe aussitôt à l'entreprise suivante). */
  onRecorded?: (r: { summary: string; undo: UndoToken; meetLink?: string | null }) => void;
  tier?: string | null;
  /** Contact ciblé (choisi dans la fiche) : le résultat, les relances et l'historique le concernent lui. */
  contactId?: string | null;
  /** Étape de la pipeline : après la prospection, les résultats proposés (et leurs effets) sont ceux de l'étape. */
  status?: PipelineStatus;
}) {
  const stageDefs = status ? stageOutcomesFor(status, channel, tier) : [];
  const outcomes: OutcomeDef[] = stageDefs.length ? stageDefs : OUTCOMES[channel];
  const record = stageDefs.length ? recordStageOutcome : recordCompanyOutcome;
  const [active, setActive] = useState<OutcomeDef | null>(null);
  const [note, setNote] = useState("");
  const [steps, setSteps] = useState<NextStep[]>([]);
  const [result, setResult] = useState<{ ok: boolean; text: string; undo?: UndoToken; meetLink?: string | null } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(def: OutcomeDef, form?: FormData) {
    const fd = form ?? new FormData();
    if (!fd.has("note")) fd.set("note", note);
    if (!fd.has("then") && steps.length) fd.set("then", serializeSteps(steps));
    if (contactId) fd.set("contactId", contactId);
    setActive(null);
    setSteps([]);
    setResult(null);
    startTransition(async () => {
      try {
        const r = await record(companyId, channel, def.key, fd);
        if (onRecorded) {
          if (r.meetLink) navigator.clipboard?.writeText(r.meetLink).catch(() => {});
          onRecorded(r);
          return;
        }
        if (r.meetLink) navigator.clipboard?.writeText(r.meetLink).catch(() => {});
        setNote("");
        setResult({ ok: true, text: r.summary, undo: r.undo, meetLink: r.meetLink });
      } catch (e) {
        setResult({ ok: false, text: errorText(e, "Échec de l'enregistrement") });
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
        setResult({ ok: false, text: errorText(e, "Échec de l'annulation") });
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Résultat</span>
      <OutcomeGrid
        outcomes={outcomes}
        active={active}
        googleReady={googleReady}
        onChoose={(def) => (def.input ? setActive(def) : submit(def))}
      />
      {active && (
        <OutcomeForm
          def={active}
          email={email}
          googleReady={googleReady}
          note={note}
          onNoteChange={setNote}
          onSubmit={(fd) => submit(active, fd)}
          onCancel={() => setActive(null)}
          interestedChoices={!stageDefs.length ? { companyId, contactId: contactId ?? null } : undefined}
          nextSteps={steps}
        />
      )}
      <NextStepsBar steps={steps} onChange={setSteps} />
      {active?.input !== "reason" && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="Note (optionnelle) — ajoutée à l'historique avec le résultat"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
            <button type="button" onClick={undo} className="rounded-lg border border-emerald-300 bg-white px-2 py-0.5 font-semibold hover:bg-emerald-100">
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
