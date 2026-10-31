"use client";

import { ArrowRight, Check, ChevronDown, ChevronUp, ExternalLink, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { clientDetail, createCalendarEntry, updateCalendarEntryStatus, updateCompanyStatus } from "@/app/actions";
import { LinkedinIcon, MailIcon, PhoneIcon } from "@/components/ChannelIcons";
import { ClientPlanEditor } from "@/components/ClientPlanEditor";
import { askConfirm } from "@/components/ConfirmDialog";
import { DateField, TimeField } from "@/components/DateFields";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { LogActionDialog } from "@/components/LogActionDialog";
import { QuickNote } from "@/components/QuickNote";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import { StatusSelect } from "@/components/StatusSelect";
import { TierPill } from "@/components/TierPill";
import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";
import type { BoardClient } from "@/lib/clientBoard";
import { clientTaskLabel } from "@/lib/clientCycle";
import { cleanHref, euros, formatPhone, shortUrl } from "@/lib/format";
import { STAGE_STATUSES, hasTime, pipelineStatusLabels } from "@/lib/labels";
import { skippedStage } from "@/lib/tierRules";
import { btn, field, iconBtn, sectionTitle } from "@/lib/ui";

type Detail = Awaited<ReturnType<typeof clientDetail>>;

const TASK_TYPES: CalendarEntryType[] = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP", "DEMO", "OTHER"];
const noSubscribe = () => () => {};

function PlanTask({ companyId, contactId, onDone }: { companyId: string; contactId: string | null; onDone: () => void }) {
  const [type, setType] = useState<CalendarEntryType>("CALL");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setError(null);
        start(async () => {
          try {
            await createCalendarEntry(data);
            onDone();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Enregistrement impossible");
          }
        });
      }}
      className="flex flex-col gap-2 rounded-xl border border-black/10 bg-slate-50 p-3"
      data-testid="client-plan-task"
    >
      <input type="hidden" name="companyId" value={companyId} />
      {contactId && <input type="hidden" name="contactId" value={contactId} />}
      <div className="flex flex-wrap items-center gap-2">
        <select name="type" aria-label="Type" value={type} onChange={(e) => setType(e.target.value as CalendarEntryType)} className={field}>
          {TASK_TYPES.map((t) => (
            <option key={t} value={t}>
              {clientTaskLabel({ type: t, notes: null })}
            </option>
          ))}
        </select>
        {hasTime(type) && <TimeField name="time" className={field} />}
      </div>
      <DateField name="date" required workday offsetDays={1} className={`${field} w-full`} ariaLabel="Date" />
      <input name="notes" aria-label="Notes" placeholder="Notes (facultatif)" className={field} />
      {error && <p className="text-sm font-medium text-red-600">{error}</p>}
      <button disabled={pending} className={`${btn("primary", "sm")} self-start`}>
        {pending ? "Enregistrement…" : "Planifier"}
      </button>
    </form>
  );
}

/** Panneau d'un client, ouvert depuis la page Clients (?client=…) : l'étape, la suite, le cycle, les contacts et les derniers échanges. */
export function ClientDrawer({ client: c, canEdit, onClose, onStep }: { client: BoardClient; canEdit: boolean; onClose: () => void; onStep: (delta: number) => void }) {
  const router = useRouter();
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<"task" | "plan" | null>(null);
  const [dialog, setDialog] = useState<PipelineStatus | null>(null);
  const [logging, setLogging] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    clientDetail(c.id)
      .then((d) => alive && setDetail(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Chargement impossible"));
    return () => {
      alive = false;
    };
  }, [c.id, version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Une fenêtre ouverte par-dessus (statut, « J'ai fait… ») garde ses touches.
      if (document.querySelector('[role="dialog"]:not([data-client-drawer])')) return;
      if (e.key === "Escape") return onClose();
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        onStep(e.key === "ArrowDown" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const reload = () => {
    setOpen(null);
    setVersion((v) => v + 1);
    router.refresh();
  };
  const taskAction = (id: string, status: "DONE" | "CANCELLED") =>
    start(async () => {
      await updateCalendarEntryStatus(id, status);
      reload();
    });

  const flow = STAGE_STATUSES.filter((s) => s !== "STANDBY" && s !== "LOST" && !skippedStage(c.tier, s));
  const here = (flow as PipelineStatus[]).indexOf(c.status);
  const upcoming = here >= 0 ? flow[here + 1] : undefined;
  const advance = () => {
    if (!upcoming) return;
    if (needsStatusDialog(upcoming)) return setDialog(upcoming);
    // Sans pop-up pour cette étape : un clic ne doit pas suffire à déclarer un client déployé.
    askConfirm(`Passer ${c.name} en ${pipelineStatusLabels[upcoming]} ?`, { danger: false }).then((yes) => {
      if (!yes) return;
      start(async () => {
        await updateCompanyStatus(c.id, upcoming);
        reload();
      });
    });
  };

  if (!mounted) return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />
      <aside
        role="dialog"
        aria-label={c.name}
        data-client-drawer
        data-testid="client-drawer"
        className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-black/10 bg-white shadow-2xl sm:max-w-md"
      >
        <header className="flex items-start gap-2 border-b border-black/5 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <TierPill tier={c.tier} />
              <h2 className="truncate text-lg font-semibold text-slate-900">{c.name}</h2>
            </div>
            <p className="flex flex-wrap items-center gap-x-3 text-sm text-slate-500">
              {c.owner && <span>{c.owner.name}</span>}
              {canEdit && c.price ? <span className="tabular-nums">{euros(c.price)}/mois</span> : null}
              {detail?.website && (
                <a href={cleanHref(detail.website)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-slate-900">
                  {shortUrl(detail.website)}
                  <ExternalLink aria-hidden className="h-3 w-3" />
                </a>
              )}
            </p>
          </div>
          <button type="button" onClick={() => onStep(-1)} aria-label="Client précédent" title="Client précédent (↑)" className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:flex">
            <ChevronUp aria-hidden className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onStep(1)} aria-label="Client suivant" title="Client suivant (↓)" className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:flex">
            <ChevronDown aria-hidden className="h-4 w-4" />
          </button>
          <button type="button" onClick={onClose} autoFocus aria-label="Fermer" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusSelect companyId={c.id} status={c.status} tier={c.tier} companyName={c.name} plainStages />
              {upcoming && (
                <button type="button" onClick={advance} disabled={pending} className={btn("primary", "sm")} data-testid="client-advance">
                  {pipelineStatusLabels[upcoming]}
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className={`text-sm font-semibold ${c.lateDays > 0 ? "text-red-600" : "text-slate-800"}`}>
              {c.label}
              {c.lateDays > 0 && ` · dépassé de ${c.lateDays} j`}
            </p>
            {c.note && <p className="text-sm italic text-slate-500">{c.note}</p>}
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className={sectionTitle}>Prochaines actions</h3>
              <span className="flex items-center gap-1">
                {detail && (
                  <button type="button" onClick={() => setLogging(true)} className={btn("ghost", "sm")}>
                    J&apos;ai fait…
                  </button>
                )}
                {canEdit && (
                  <button type="button" onClick={() => setOpen(open === "task" ? null : "task")} aria-expanded={open === "task"} className={btn("secondary", "sm")}>
                    Planifier
                  </button>
                )}
              </span>
            </div>
            {open === "task" && <PlanTask companyId={c.id} contactId={detail?.contacts[0]?.id ?? null} onDone={reload} />}
            {detail?.tasks.length === 0 && open !== "task" && <p className="text-sm font-medium text-amber-700">Aucune action prévue.</p>}
            <ul className="flex flex-col gap-1.5">
              {detail?.tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg border border-black/5 bg-slate-50 p-2">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className={`font-medium ${t.late ? "text-red-600" : "text-slate-800"}`}>
                      {t.label} · {t.when}
                    </p>
                    {t.notes && <p className="line-clamp-2 text-xs text-slate-500">{t.notes}</p>}
                  </div>
                  {t.href ? (
                    <Link href={t.href} className={btn("primary", "sm")}>
                      Traiter
                    </Link>
                  ) : (
                    <button type="button" onClick={() => taskAction(t.id, "DONE")} disabled={pending} aria-label="Marquer comme fait" title="Marquer comme fait" className={iconBtn("success")}>
                      <Check aria-hidden className="h-4 w-4" />
                    </button>
                  )}
                  <button type="button" onClick={() => taskAction(t.id, "CANCELLED")} disabled={pending} aria-label="Supprimer cette tâche" title="Supprimer cette tâche" className={iconBtn("danger")}>
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            <QuickNote companyId={c.id} onSaved={() => setVersion((v) => v + 1)} />
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className={sectionTitle}>Cycle</h3>
              {canEdit && c.status !== "DEPLOYMENT" && (
                <button type="button" onClick={() => setOpen(open === "plan" ? null : "plan")} aria-expanded={open === "plan"} className={btn("ghost", "sm")}>
                  Ajuster les dates{c.customized ? " · ajustées" : ""}
                </button>
              )}
            </div>
            {open === "plan" && detail && <ClientPlanEditor companyId={c.id} fields={detail.fields} note={c.note ?? ""} customized={c.customized} onDone={reload} />}
            <ol className="flex flex-col">
              {c.stages.map((s, i) => (
                <li key={s.key} className="relative flex gap-3 pb-3 last:pb-0">
                  {i < c.stages.length - 1 && <span className="absolute bottom-0 left-[9px] top-5 w-0.5 bg-slate-200" />}
                  <span
                    className={`z-[1] flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      s.state === "done" ? "bg-brand text-on-brand" : s.state === "current" ? (c.lateDays > 0 ? "bg-red-500" : "bg-sky-500") : "border-2 border-slate-300 bg-[var(--color-white)]"
                    }`}
                  >
                    {s.state === "done" && <Check aria-hidden className="h-3 w-3" />}
                  </span>
                  <p className="min-w-0 text-sm">
                    <span className={`block font-semibold ${s.state === "todo" ? "text-slate-500" : "text-slate-900"}`}>{s.label}</span>
                    <span className="block text-xs text-slate-500">{s.range}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {detail && detail.contacts.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className={sectionTitle}>Contacts</h3>
              <ul className="flex flex-col gap-2">
                {detail.contacts.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900">{p.name}</p>
                      {p.role && <p className="truncate text-xs text-slate-500">{p.role}</p>}
                    </div>
                    {p.phone && (
                      <a href={`tel:${p.phone}`} aria-label={`Appeler ${p.name}`} title={formatPhone(p.phone)} className={iconBtn()}>
                        <PhoneIcon className="h-4 w-4" />
                      </a>
                    )}
                    {p.email && (
                      <a href={`mailto:${p.email}`} aria-label={`Écrire à ${p.name}`} title={p.email} className={iconBtn()}>
                        <MailIcon className="h-4 w-4" />
                      </a>
                    )}
                    {p.linkedin && (
                      <a href={cleanHref(p.linkedin)} target="_blank" rel="noopener noreferrer" aria-label={`LinkedIn de ${p.name}`} className={iconBtn()}>
                        <LinkedinIcon className="h-4 w-4" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h3 className={sectionTitle}>Derniers échanges</h3>
            {detail ? <HistoryTimeline items={detail.history} empty="Aucun échange pour l'instant." /> : <p className="text-sm text-slate-500">{error ?? "Chargement…"}</p>}
            <Link href={`/companies/${c.id}`} className={`${btn("secondary", "sm")} self-start`}>
              Ouvrir la fiche complète
            </Link>
          </section>
        </div>
      </aside>
      {dialog && (
        <StatusChangeDialog
          companyId={c.id}
          companyName={c.name}
          status={dialog}
          onClose={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
      {logging && detail && (
        <LogActionDialog
          companyId={c.id}
          companyName={c.name}
          status={c.status}
          tier={c.tier}
          contacts={detail.contacts}
          defaultContactId={detail.contacts[0]?.id ?? null}
          googleReady={detail.googleReady}
          onClose={() => {
            setLogging(false);
            reload();
          }}
        />
      )}
    </>,
    document.body
  );
}
