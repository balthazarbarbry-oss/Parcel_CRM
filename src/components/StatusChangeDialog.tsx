"use client";

import { BookedWeekField } from "@/components/BookedWeekField";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { changeStatusWithDetails, statusDialogData, summarizeForRecontact } from "@/app/actions";
import { DateField, TimeInput } from "@/components/DateFields";
import type { PipelineStatus } from "@/generated/prisma";
import { pipelineStatusLabels } from "@/lib/labels";
import { REFUSAL_REASONS } from "@/lib/outcomes";
import { errorText } from "@/lib/format";

/** Statuts qui ouvrent un pop-up quand on y déplace une entreprise (tous ceux qui se choisissent, sauf « Prospect »). */
export const DIALOG_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT", "LOST"];
export const needsStatusDialog = (status: PipelineStatus) => DIALOG_STATUSES.includes(status);

type Data = Awaited<ReturnType<typeof statusDialogData>>;

const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm w-full";
const label = "flex flex-col gap-1 text-sm";
const labelText = "text-xs font-bold uppercase tracking-wide text-slate-500";

function Check({ name, children, defaultChecked }: { name: string; children: ReactNode; defaultChecked?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4" />
      {children}
    </label>
  );
}

/** Ce que le pop-up recueille pour chaque statut (sous le titre). */
const SUBTITLE: Partial<Record<PipelineStatus, string>> = {
  DEMO_SCHEDULED: "date, notes et actions à planifier pour la démo",
  AWAITING_TEST: "début de l'attente, chaleur de 1 à 5, documentation et notes ; appel facultatif",
  TESTING: "dates du test (1 semaine par défaut), documentation et notes ; appel facultatif",
  PILOT_1: "fin du test, avis sur la solution et suite",
  PILOT_2: "début et paramétrage du pilote",
  AWAITING_PRODUCTION: "pilote concluant : notes et prochain point",
  STANDBY: "client intéressé, pas le moment : date pour recontacter, chaleur de 1 à 5, raisons",
  DORMANT: "pas un sujet pour l'instant : date pour recontacter et raisons",
  LOST: "la cause de la perte",
};

/**
 * Pop-up affiché quand une entreprise change d'étape : on y recueille ce qui compte pour cette étape (dates, paramétrage, documentation,
 * avis, cause de la perte…), puis tout est créé d'un coup (statut, tâches, historique). Une date d'appel n'est imposée que pour la démo
 * et le passage en « À recontacter » ; ailleurs, on la pose seulement si on le veut.
 */
export function StatusChangeDialog({
  companyId,
  companyName,
  status,
  onClose,
}: {
  companyId: string;
  companyName: string;
  status: PipelineStatus;
  onClose: () => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string[] | null>(null);
  const [pending, startTransition] = useTransition();
    const [agenda, setAgenda] = useState(true);
  const [invite, setInvite] = useState(true);
  // Démo acceptée sans date précise : ni date, ni agenda, ni actions calées sur la date.
  const [tbd, setTbd] = useState(false);
  const isDemo = status === "DEMO_SCHEDULED";
  // À recontacter : client intéressé, pas le moment ; date de reprise de contact (un mois par défaut), chaleur de 1 à 5 et résumé.
  // Chaud à recontacter (avec la chaleur) ou En veille : même formulaire, date de reprise de contact et raisons.
  const isStandby = status === "STANDBY" || status === "DORMANT";
  const isLost = status === "LOST";
  // Appel ou mail à une date : facultatif après la démo (coché à la demande).
  const [withCall, setWithCall] = useState(false);
  // Pilotes et paramétrage du déploiement : Tiers 1 et 2 (et fiches sans Tier).
  const full = data?.tier !== "T3";

  useEffect(() => {
    let alive = true;
    statusDialogData(companyId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorText(e, "Chargement impossible")));
    return () => {
      alive = false;
    };
  }, [companyId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const emails = data?.contacts.flatMap((c) => c.emails.map((m) => ({ key: `${c.id}::${m}`, contactId: c.id, email: m, name: c.name }))) ?? [];

  function submit(form: FormData) {
    setError(null);
    startTransition(async () => {
      try {
        const r = await changeStatusWithDetails(companyId, status, form);
        setResult(r.summary);
      } catch (e) {
        setError(errorText(e, "Enregistrement impossible"));
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Changement de statut" className="w-full max-w-xl rounded-xl bg-white shadow-2xl">
        <div className={`rounded-t-xl border-b px-6 py-4 ${isDemo ? "border-blue-200 bg-blue-50" : status === "DORMANT" ? "border-stone-200 bg-stone-50" : isStandby ? "border-pink-200 bg-pink-50" : isLost ? "border-red-200 bg-red-50" : "border-cyan-200 bg-cyan-50"}`}>
          <h2 className="text-lg font-bold text-slate-900">{pipelineStatusLabels[status]}</h2>
          <p className="text-sm text-slate-600">
            {companyName} · {SUBTITLE[status] ?? (full ? "paramétrage du déploiement, documentation et notes" : "documentation et notes")}
          </p>
        </div>

        {result ? (
          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="font-semibold text-emerald-800">✓ Statut mis à jour</p>
            <ul className="list-disc pl-5 text-sm text-slate-700">
              {result.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <button type="button" onClick={onClose} className="self-start rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
              Fermer
            </button>
          </div>
        ) : !data ? (
          <div className="px-6 py-8 text-sm text-slate-500">
            {error ? <span className="text-red-600">{error}</span> : "Chargement…"}
            {error && (
              <button type="button" onClick={onClose} className="ml-3 underline">
                Fermer
              </button>
            )}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(new FormData(e.currentTarget));
            }}
            className="flex flex-col gap-4 px-6 py-5"
          >
            {isDemo ? (
              <>
                {!tbd && (
                <div className="grid grid-cols-2 gap-3">
                  <label className={`${label} col-span-2`}>
                    <span className={labelText}>Date</span>
                    <DateField name="date" required offsetDays={2} className={field} autoFocus />
                  </label>
                  <label className={label}>
                    <span className={labelText}>Heure</span>
                    <TimeInput name="time" required defaultValue="10:00" className={field} />
                  </label>
                  <label className={label}>
                    <span className={labelText}>Durée</span>
                    <select name="minutes" defaultValue="30" className={field}>
                      <option value="30">30 min</option>
                      <option value="45">45 min</option>
                      <option value="60">1 h</option>
                    </select>
                  </label>
                </div>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="dateTbd" checked={tbd} onChange={(e) => setTbd(e.target.checked)} className="h-4 w-4" data-testid="demo-date-tbd" />
                  Date pas encore définie
                </label>
                <label className={label}>
                  <span className={labelText}>Email du prospect (invitation)</span>
                  <input type="email" name="email" defaultValue={emails[0]?.email ?? ""} placeholder="prenom@entreprise.fr" className={field} />
                </label>
                <BookedWeekField />
                {tbd ? null : data.googleReady ? (
                  <div className="flex flex-col gap-2">
                    <input type="hidden" name="agendaForm" value="1" />
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="agenda" checked={agenda} onChange={(e) => setAgenda(e.target.checked)} className="h-4 w-4" />
                      Ajouter à mon agenda Google (avec un lien Google Meet)
                    </label>
                    <label className={`flex items-center gap-2 text-sm ${agenda ? "" : "opacity-50"}`}>
                      <input type="checkbox" name="invite" checked={agenda && invite} disabled={!agenda} onChange={(e) => setInvite(e.target.checked)} className="h-4 w-4" />
                      Envoyer l&apos;invitation au prospect par email
                    </label>
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">
                    <Link href="/calendar" className="text-blue-800 underline">
                      Connecte Google Agenda
                    </Link>{" "}
                    pour envoyer automatiquement l&apos;invitation Google Meet.
                  </p>
                )}
                <label className={label}>
                  <span className={labelText}>Notes</span>
                  <textarea name="demoNotes" rows={3} placeholder="Contexte, besoins évoqués, points à montrer, participants…" className={field} />
                </label>
                {!tbd && (
                <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <legend className={`${labelText} px-1`}>Actions à planifier</legend>
                  <Check name="prepConfirm" defaultChecked>Mail de confirmation la veille</Check>
                  <Check name="prepCall" defaultChecked>Appel de rappel le matin de la démo</Check>
                  <Check name="prepReady">Préparer la démo (la veille, 16 h)</Check>
                  <Check name="prepRecap" defaultChecked>Envoyer le récap le lendemain de la démo</Check>
                </fieldset>
                )}
              </>
            ) : isStandby ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                    <label className={`${label} col-span-2`}>
                      <span className={labelText}>Recontacter le</span>
                      <DateField name="date" required offsetDays={status === "DORMANT" ? 90 : 30} className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Heure</span>
                      <TimeInput name="time" required defaultValue="10:00" className={field} />
                    </label>
                    {(
                      <label className={label}>
                        <span className={labelText}>Par</span>
                        <select name="nextType" defaultValue="CALL" className={field}>
                          <option value="CALL">Appel</option>
                          <option value="EMAIL">Mail</option>
                          <option value="LINKEDIN">Message LinkedIn</option>
                        </select>
                      </label>
                    )}
                  </div>
                {status === "STANDBY" && <Warmth defaultValue={data.warmth} />}
                <RecontactSummary companyId={companyId} defaultValue={data.recontactSummary ?? ""} />
                <MailExchanges mails={data.mails} />
                <label className={label}>
                  <span className={labelText}>Assigné à</span>
                  <select name="assigneeId" defaultValue={data.assignedToId ?? data.meId} className={field}>
                    {data.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-slate-500">Les relances et la démo prévues s&apos;arrêtent. Le client reste dans Clients (« {pipelineStatusLabels[status]} »), sans alerte, et revient en tête le jour prévu.</p>
              </>
            ) : isLost ? (
              <>
                <label className={label}>
                  <span className={labelText}>Cause</span>
                  <select name="reason" required defaultValue="" className={field} autoFocus>
                    <option value="" disabled>
                      Choisis la cause…
                    </option>
                    {REFUSAL_REASONS.filter((r) => r.key !== "WRONG_PERSON").map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  <span className={labelText}>Précisions</span>
                  <textarea name="details" required rows={3} placeholder="Ce qui a bloqué, ce qu'il a dit, ce qui pourrait le faire revenir…" className={field} />
                </label>
                <p className="text-xs text-slate-500">Les relances et la démo prévues s&apos;arrêtent ; la cause reste dans l&apos;historique de la fiche.</p>
              </>
            ) : (
              <>
                {status === "AWAITING_TEST" && (
                  <>
                    <label className={label}>
                      <span className={labelText}>En attente depuis le</span>
                      <DateField name="since" defaultValue={data.demoDay ?? undefined} className={field} />
                      <span className="text-xs text-slate-500">Par défaut, le jour du call de démo.</span>
                    </label>
                    <Warmth defaultValue={data.warmth} />
                  </>
                )}
                {status === "TESTING" && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className={label}>
                      <span className={labelText}>Début du test</span>
                      <DateField name="start" className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Fin prévue</span>
                      <DateField name="end" offsetDays={7} className={field} />
                    </label>
                    <p className="col-span-2 -mt-1 text-xs text-slate-500">1 semaine par défaut ; il se rallonge quand tu veux depuis Clients (dates du cycle).</p>
                  </div>
                )}
                {status === "PILOT_1" && (
                  <>
                    <label className={label}>
                      <span className={labelText}>Fin du test le</span>
                      <DateField name="testEnd" className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Avis sur la solution</span>
                      <textarea name="opinion" rows={3} placeholder="Ce qui lui a plu, ce qui a manqué, les chiffres du test…" className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Passage au pilote</span>
                      <select name="next" defaultValue="" className={field}>
                        <option value="">Pas encore discuté</option>
                        <option value="yes">Probable</option>
                        <option value="maybe">À confirmer</option>
                        <option value="no">Peu probable</option>
                      </select>
                    </label>
                  </>
                )}
                {status === "PILOT_2" && (
                  <label className={label}>
                    <span className={labelText}>Début du pilote</span>
                    <DateField name="start" className={field} />
                  </label>
                )}
                {(status === "PILOT_2" || (status === "DEPLOYMENT" && full)) && (
                  <fieldset className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <legend className={`${labelText} px-1`}>Paramétrage {status === "PILOT_2" ? "du pilote" : "du déploiement"}</legend>
                    <label className={label}>
                      <span className={labelText}>Part du trafic (%)</span>
                      <input type="number" name="traffic" min={0} max={100} step="any" placeholder="Ex. 20" className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Catégorie</span>
                      <input name="scope" placeholder="Ex. vélos électriques" className={field} />
                    </label>
                    <label className={`${label} col-span-2`}>
                      <span className={labelText}>Point d&apos;entrée</span>
                      <input name="entry" placeholder="Ex. barre de recherche, fiche produit, page d'accueil" className={field} />
                    </label>
                  </fieldset>
                )}
                {(status === "AWAITING_TEST" || status === "TESTING" || status === "DEPLOYMENT") && (
                  <>
                    <input type="hidden" name="docsField" value="1" />
                    <Check name="docs">Documentation envoyée</Check>
                  </>
                )}
                <label className={label}>
                  <span className={labelText}>Notes</span>
                  <textarea name="trialNotes" rows={3} placeholder="Ce qu'il teste, qui l'utilise, ce qui reste à voir…" className={field} />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="withCall" checked={withCall} onChange={(e) => setWithCall(e.target.checked)} className="h-4 w-4" />
                  {status === "PILOT_1" ? "Planifier le call de fin de test" : "Planifier un appel ou un mail"}
                </label>
                {withCall && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className={`${label} col-span-2`}>
                      <span className={labelText}>Le</span>
                      <DateField name="date" required offsetDays={isStandby ? 30 : 2} className={field} />
                    </label>
                    <label className={label}>
                      <span className={labelText}>Heure</span>
                      <TimeInput name="time" required defaultValue="10:00" className={field} />
                    </label>
                    {status !== "PILOT_1" && (
                      <label className={label}>
                        <span className={labelText}>Par</span>
                        <select name="nextType" defaultValue="CALL" className={field}>
                          <option value="CALL">Appel</option>
                          <option value="EMAIL">Mail</option>
                          <option value="LINKEDIN">Message LinkedIn</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}
                <label className={label}>
                  <span className={labelText}>Assigné à</span>
                  <select name="assigneeId" defaultValue={data.assignedToId ?? data.meId} className={field}>
                    {data.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {error && <p className="text-sm font-medium text-red-600">{error}</p>}
            <div className="flex items-center gap-3">
              <button type="submit" disabled={pending} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
                {pending ? "Enregistrement…" : "Valider et changer de statut"}
              </button>
              <button type="button" onClick={onClose} className="text-sm text-slate-600 hover:underline">
                Annuler
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}

/** Chaleur du client à recontacter : de 1 (tiède) à 5 (très chaud), obligatoire. */
export const WARMTH_LABELS = ["Tiède", "Curieux", "Intéressé", "Chaud", "Très chaud"] as const;
function Warmth({ defaultValue }: { defaultValue: number | null }) {
  return (
    <fieldset className={label}>
      <legend className={`${labelText} mb-1`}>Chaleur du client</legend>
      <div className="grid grid-cols-5 gap-1.5" data-testid="warmth">
        {WARMTH_LABELS.map((l, i) => (
          <label key={l} className="flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border border-slate-300 bg-white px-1 py-2 text-center has-[:checked]:border-brand has-[:checked]:bg-brand has-[:checked]:text-on-brand">
            <input type="radio" name="warmth" value={i + 1} required defaultChecked={defaultValue === i + 1} className="sr-only" />
            <span className="text-base font-bold tabular-nums">{i + 1}</span>
            <span className="text-[11px] leading-tight">{l}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Résumé de la situation, à écrire ou à faire rédiger par l'IA d'après les échanges (mails, appels, notes). */
function RecontactSummary({ companyId, defaultValue }: { companyId: string; defaultValue: string }) {
  const [text, setText] = useState(defaultValue);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <label className={label}>
      <span className="flex items-center justify-between gap-2">
        <span className={labelText}>Raisons et résumé</span>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              try {
                setText(await summarizeForRecontact(companyId));
              } catch (e) {
                setError(errorText(e, "Résumé IA impossible"));
              }
            })
          }
          className="rounded-md bg-white px-2 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-60"
        >
          {pending ? "Résumé en cours…" : "Résumer les échanges avec l'IA"}
        </button>
      </span>
      <textarea
        name="summary"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Où on en est, pourquoi ce n'est pas le moment (budget l'an prochain, refonte du site…), ce qui le fera bouger"
        className={field}
      />
      {error && <span className="text-xs text-red-700">{error}</span>}
    </label>
  );
}

/** Derniers échanges de mails avec l'entreprise (envoyés et reçus), pour écrire le résumé sans quitter le pop-up. */
function MailExchanges({ mails }: { mails: Data["mails"] }) {
  if (!mails.length) return <p className="text-xs text-slate-500">Aucun échange de mail avec cette entreprise.</p>;
  return (
    <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm" data-testid="recontact-mails">
      <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-slate-500">Échanges de mails ({mails.length})</summary>
      <ol className="mt-2 flex max-h-56 flex-col gap-2 overflow-y-auto">
        {mails.map((m) => (
          <li key={m.id} className="border-l-2 border-red-200 pl-2">
            <p className="text-xs text-slate-500">
              {m.day} · {m.who}
            </p>
            {m.subject && <p className="text-xs font-semibold text-slate-700">{m.subject}</p>}
            <p className="line-clamp-3 whitespace-pre-wrap text-xs text-slate-700">{m.content}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}
