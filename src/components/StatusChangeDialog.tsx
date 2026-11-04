"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { changeStatusWithDetails, statusDialogData } from "@/app/actions";
import { DateField, TimeInput } from "@/components/DateFields";
import type { PipelineStatus } from "@/generated/prisma";
import { pipelineStatusLabels } from "@/lib/labels";
import { errorText } from "@/lib/format";

/** Statuts qui ouvrent un pop-up quand on y déplace une entreprise. */
export const DIALOG_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "STANDBY"];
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

/**
 * Pop-up affiché quand une entreprise passe en « Call de démo planifié » ou « En test » :
 * on y recueille la date, les notes et les actions à planifier, puis tout est créé d'un coup (statut, tâches, historique).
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
  const isDemo = status === "DEMO_SCHEDULED";
  // En veille : client chaud, pas un sujet tout de suite ; on choisit la date de réveil (un mois par défaut).
  const isStandby = status === "STANDBY";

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
        <div className={`rounded-t-xl border-b px-6 py-4 ${isDemo ? "border-blue-200 bg-blue-50" : isStandby ? "border-pink-200 bg-pink-50" : "border-cyan-200 bg-cyan-50"}`}>
          <h2 className="text-lg font-bold text-slate-900">{pipelineStatusLabels[status]}</h2>
          <p className="text-sm text-slate-600">
            {companyName} · {isDemo ? "date, notes et actions à planifier pour la démo" : isStandby ? "client chaud, pas le moment : date de réveil et notes" : "prochain contact, notes et responsable"}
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
                <label className={label}>
                  <span className={labelText}>Email du prospect (invitation)</span>
                  <input type="email" name="email" defaultValue={emails[0]?.email ?? ""} placeholder="prenom@entreprise.fr" className={field} />
                </label>
                {data.googleReady ? (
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
                <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <legend className={`${labelText} px-1`}>Actions à planifier</legend>
                  <Check name="prepConfirm" defaultChecked>Mail de confirmation la veille</Check>
                  <Check name="prepCall" defaultChecked>Appel de rappel le matin de la démo</Check>
                  <Check name="prepReady">Préparer la démo (la veille, 16 h)</Check>
                  <Check name="prepRecap" defaultChecked>Envoyer le récap le lendemain de la démo</Check>
                </fieldset>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className={`${label} col-span-2`}>
                    <span className={labelText}>{isStandby ? "Réveil : reprendre contact le" : "Prochain contact"}</span>
                    <DateField name="date" required offsetDays={isStandby ? 30 : 2} className={field} autoFocus />
                  </label>
                  <label className={label}>
                    <span className={labelText}>Heure</span>
                    <TimeInput name="time" required defaultValue="10:00" className={field} />
                  </label>
                  <label className={label}>
                    <span className={labelText}>Par</span>
                    <select name="nextType" defaultValue="CALL" className={field}>
                      <option value="CALL">Appel</option>
                      <option value="EMAIL">Mail</option>
                      <option value="LINKEDIN">Message LinkedIn</option>
                    </select>
                  </label>
                </div>
                <label className={label}>
                  <span className={labelText}>{isStandby ? "Pourquoi ce n'est pas le moment" : "Notes sur l'essai"}</span>
                  <textarea
                    name="trialNotes"
                    rows={3}
                    placeholder={isStandby ? "Budget l'an prochain, refonte du site en cours, attend la saison… et ce qui le fera bouger" : "Ce qu'il teste, qui l'utilise, ce qui reste à voir…"}
                    className={field}
                  />
                </label>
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
                <p className="text-xs text-slate-500">
                  {isStandby
                    ? "Les relances et la démo prévues s'arrêtent. Le client reste dans Clients, sans alerte, et revient en tête le jour du réveil."
                    : "Pas de séquence imposée : à chaque appel ou mail, tu choisis le prochain contact."}
                </p>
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
