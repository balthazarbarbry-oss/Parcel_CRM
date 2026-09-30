"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { addDays, format } from "date-fns";
import { changeStatusWithDetails, statusDialogData } from "@/app/actions";
import type { PipelineStatus } from "@/generated/prisma";

/** Statuts qui ouvrent un pop-up quand on y déplace une entreprise. */
export const DIALOG_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "PROPOSAL_TO_SEND"];
export const needsStatusDialog = (status: PipelineStatus) => DIALOG_STATUSES.includes(status);

type Data = Awaited<ReturnType<typeof statusDialogData>>;

const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm w-full";
const label = "flex flex-col gap-1 text-sm";
const labelText = "text-[11px] font-bold uppercase tracking-wide text-slate-500";

function Check({ name, children, defaultChecked }: { name: string; children: ReactNode; defaultChecked?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4" />
      {children}
    </label>
  );
}

/**
 * Pop-up affiché quand une entreprise passe en « Call de démo planifié » ou « Proposition à envoyer » :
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
  const [pick, setPick] = useState("");
  const [framingCall, setFramingCall] = useState(false);
  const [agenda, setAgenda] = useState(true);
  const [invite, setInvite] = useState(true);
  const [defaults] = useState(() => ({
    demoDate: format(addDays(new Date(), 2), "yyyy-MM-dd"),
    deadline: format(addDays(new Date(), 3), "yyyy-MM-dd"),
    framingDate: format(addDays(new Date(), 1), "yyyy-MM-dd"),
  }));
  const isDemo = status === "DEMO_SCHEDULED";

  useEffect(() => {
    let alive = true;
    statusDialogData(companyId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Chargement impossible"));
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
  const chosen = pick === "other" ? null : (emails.find((e) => e.key === pick) ?? emails[0] ?? null);

  function submit(form: FormData) {
    setError(null);
    startTransition(async () => {
      try {
        const r = await changeStatusWithDetails(companyId, status, form);
        setResult(r.summary);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Enregistrement impossible");
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Changement de statut" className="w-full max-w-xl rounded-2xl bg-white shadow-2xl">
        <div className={`rounded-t-2xl border-b px-6 py-4 ${isDemo ? "border-blue-200 bg-blue-50" : "border-amber-200 bg-amber-50"}`}>
          <h2 className="text-lg font-bold text-slate-900">{isDemo ? "Call de démo planifié" : "Proposition à envoyer"}</h2>
          <p className="text-sm text-slate-600">
            {companyName} · {isDemo ? "date, notes et actions à planifier pour la démo" : "deadline, adresse d'envoi, cadrage et responsable"}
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
            <button type="button" onClick={onClose} className="self-start rounded-md bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900">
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
                <div className="grid grid-cols-3 gap-3">
                  <label className={label}>
                    <span className={labelText}>Date</span>
                    <input type="date" name="date" required defaultValue={defaults.demoDate} className={field} autoFocus />
                  </label>
                  <label className={label}>
                    <span className={labelText}>Heure</span>
                    <input type="time" name="time" required defaultValue="10:00" className={field} />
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
                <fieldset className="flex flex-col gap-2 rounded-xl border border-black/10 bg-slate-50 p-4">
                  <legend className={`${labelText} px-1`}>Actions à planifier</legend>
                  <Check name="prepConfirm" defaultChecked>Mail de confirmation la veille</Check>
                  <Check name="prepCall" defaultChecked>Appel de rappel le matin de la démo</Check>
                  <Check name="prepReady">Préparer la démo (la veille, 16 h)</Check>
                  <Check name="prepRecap" defaultChecked>Envoyer le récap le lendemain de la démo</Check>
                </fieldset>
              </>
            ) : (
              <>
                <label className={label}>
                  <span className={labelText}>Deadline d&apos;envoi</span>
                  <input type="date" name="date" required defaultValue={defaults.deadline} className={field} autoFocus />
                </label>
                <div className="flex flex-col gap-2">
                  <label className={label}>
                    <span className={labelText}>Mail d&apos;envoi</span>
                    <select value={pick || chosen?.key || "other"} onChange={(e) => setPick(e.target.value)} className={field}>
                      {emails.map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.name} — {m.email}
                        </option>
                      ))}
                      <option value="other">Autre adresse…</option>
                    </select>
                  </label>
                  <input type="hidden" name="sendContactId" value={chosen?.contactId ?? data.contacts[0]?.id ?? ""} />
                  {chosen ? (
                    <input type="hidden" name="sendEmail" value={chosen.email} />
                  ) : (
                    <input type="email" name="sendEmail" required placeholder="Adresse où envoyer la proposition" className={field} />
                  )}
                </div>
                <label className={label}>
                  <span className={labelText}>Cadrage de la proposition</span>
                  <textarea name="framing" rows={4} placeholder="Besoins, périmètre, budget, contraintes, personne qui valide…" className={field} />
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
                <fieldset className="flex flex-col gap-3 rounded-xl border border-black/10 bg-slate-50 p-4">
                  <legend className={`${labelText} px-1`}>Actions à planifier</legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="framingCall" checked={framingCall} onChange={(e) => setFramingCall(e.target.checked)} className="h-4 w-4" />
                    Planifier un call de cadrage
                  </label>
                  {framingCall && (
                    <div className="grid grid-cols-2 gap-3">
                      <input type="date" name="framingDate" required defaultValue={defaults.framingDate} className={field} aria-label="Date du call de cadrage" />
                      <input type="time" name="framingTime" required defaultValue="10:00" className={field} aria-label="Heure du call de cadrage" />
                    </div>
                  )}
                  <p className="text-xs text-slate-500">La tâche « Envoyer la proposition » est créée à la deadline choisie, au nom de la personne assignée.</p>
                </fieldset>
              </>
            )}

            {error && <p className="text-sm font-medium text-red-600">{error}</p>}
            <div className="flex items-center gap-3">
              <button type="submit" disabled={pending} className="rounded-md bg-blue-950 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60">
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
