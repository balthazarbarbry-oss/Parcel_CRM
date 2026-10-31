"use client";

import { ArrowRight, Check, ChevronDown, ChevronUp, ExternalLink, Maximize2, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { companyPeek, createCalendarEntry, updateCalendarEntryStatus, updateCompanyStatus } from "@/app/actions";
import { LinkedinIcon, MailIcon, PhoneIcon } from "@/components/ChannelIcons";
import { ClientPlanEditor } from "@/components/ClientPlanEditor";
import { askConfirm } from "@/components/ConfirmDialog";
import { DateField, TimeField } from "@/components/DateFields";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { LogActionDialog } from "@/components/LogActionDialog";
import { QuickNote } from "@/components/QuickNote";
import { Bar } from "@/components/Skeleton";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import { StatusSelect } from "@/components/StatusSelect";
import { TierPill } from "@/components/TierPill";
import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";
import { clientTaskLabel } from "@/lib/clientCycle";
import { cleanHref, euros, formatPhone, shortUrl } from "@/lib/format";
import { STAGE_STATUSES, hasTime, pipelineStatusLabels } from "@/lib/labels";
import { skippedStage } from "@/lib/tierRules";
import { btn, field, iconBtn, sectionTitle } from "@/lib/ui";

type Peek = Awaited<ReturnType<typeof companyPeek>>;

const PARAM = "fiche";
/** Pages sous /companies qui ne sont pas des fiches. */
const NOT_A_COMPANY = new Set(["new", "corbeille", "duplicates", "nettoyage", "secteurs"]);
const noSubscribe = () => () => {};
const TASK_TYPES: CalendarEntryType[] = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP", "DEMO", "OTHER"];

/** Identifiant de la fiche visée par un lien du CRM ; rien pour une autre page ou un lien précis (#tâches, ?onglet…). */
function companyOf(link: HTMLAnchorElement) {
  const url = new URL(link.href);
  const id = url.pathname.match(/^\/companies\/([^/]+)$/)?.[1];
  return url.origin === window.location.origin && id && !NOT_A_COMPANY.has(id) && !url.search && !url.hash ? id : null;
}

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
      data-testid="peek-plan-task"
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

function Panel({ id, hint, onClose, onStep }: { id: string; hint: string | null; onClose: () => void; onStep: (delta: number) => void }) {
  const router = useRouter();
  const [data, setData] = useState<Peek | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<"task" | "plan" | null>(null);
  const [dialog, setDialog] = useState<PipelineStatus | null>(null);
  const [logging, setLogging] = useState(false);
  const [pending, start] = useTransition();
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    let alive = true;
    companyPeek(id)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Chargement impossible"));
    return () => {
      alive = false;
    };
  }, [id, version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Une fenêtre ouverte par-dessus (statut, « J'ai fait… ») garde ses touches.
      if (document.querySelector('[role="dialog"]:not([data-company-peek]), [role="alertdialog"]')) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        return onClose();
      }
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      // Les raccourcis de la page derrière (résultat du cockpit, tri…) ne doivent pas agir sous le panneau.
      if (e.key.length === 1) e.stopImmediatePropagation();
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        box.current?.querySelector<HTMLInputElement>('input[name="content"]')?.focus();
      }
      if (e.key === "Enter" && t.tagName !== "BUTTON" && t.tagName !== "A") {
        e.stopImmediatePropagation();
        router.push(`/companies/${id}`);
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onStep(e.key === "ArrowDown" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [id, onClose, onStep, router]);

  const reload = () => {
    setOpen(null);
    setVersion((v) => v + 1);
    router.refresh();
  };
  const taskAction = (taskId: string, status: "DONE" | "CANCELLED") =>
    start(async () => {
      await updateCalendarEntryStatus(taskId, status);
      reload();
    });

  const c = data?.client ?? null;
  const flow = data ? STAGE_STATUSES.filter((s) => s !== "STANDBY" && s !== "LOST" && !skippedStage(data.tier, s)) : [];
  const here = data ? (flow as PipelineStatus[]).indexOf(data.status) : -1;
  const upcoming = here >= 0 ? flow[here + 1] : undefined;
  const advance = () => {
    if (!upcoming || !data) return;
    if (needsStatusDialog(upcoming)) return setDialog(upcoming);
    // Sans pop-up pour cette étape : un clic ne doit pas suffire à déclarer un client déployé.
    askConfirm(`Passer ${data.name} en ${pipelineStatusLabels[upcoming]} ?`, { danger: false }).then((yes) => {
      if (!yes) return;
      start(async () => {
        await updateCompanyStatus(id, upcoming);
        reload();
      });
    });
  };

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />
      <aside
        ref={box}
        role="dialog"
        aria-label={data?.name ?? hint ?? "Fiche"}
        data-company-peek
        data-testid="company-peek"
        className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-black/10 bg-white shadow-2xl sm:max-w-md"
      >
        <header className="flex items-start gap-1 border-b border-black/5 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {data && <TierPill tier={data.tier} />}
              <h2 className="truncate text-lg font-semibold text-slate-900">{data?.name ?? hint ?? "Chargement…"}</h2>
            </div>
            <p className="flex flex-wrap items-center gap-x-3 text-sm text-slate-500">
              {data?.owner && <span>{data.owner}</span>}
              {data?.price ? <span className="tabular-nums">{euros(data.price)}/mois</span> : null}
              {data?.facts && <span>{data.facts}</span>}
              {data?.website && (
                <a href={cleanHref(data.website)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-slate-900">
                  {shortUrl(data.website)}
                  <ExternalLink aria-hidden className="h-3 w-3" />
                </a>
              )}
            </p>
          </div>
          <button type="button" onClick={() => onStep(-1)} aria-label="Fiche précédente" title="Fiche précédente (↑)" className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:flex">
            <ChevronUp aria-hidden className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onStep(1)} aria-label="Fiche suivante" title="Fiche suivante (↓)" className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:flex">
            <ChevronDown aria-hidden className="h-4 w-4" />
          </button>
          <Link href={`/companies/${id}`} data-full-page aria-label="Ouvrir la fiche complète" title="Ouvrir la fiche complète (Entrée)" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <Maximize2 aria-hidden className="h-4 w-4" />
          </Link>
          <button type="button" onClick={onClose} autoFocus aria-label="Fermer" title="Fermer (Échap)" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </header>

        {!data ? (
          <div className="flex flex-col gap-3 p-4" role="status" aria-busy={!error}>
            {error ? (
              <>
                <p className="text-sm font-medium text-red-600">{error}</p>
                <Link href={`/companies/${id}`} data-full-page className={`${btn("secondary", "sm")} self-start`}>
                  Ouvrir la fiche
                </Link>
              </>
            ) : (
              <>
                <Bar className="h-7 w-40" />
                <Bar className="h-20 w-full" />
                <Bar className="h-40 w-full" />
              </>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
            <section className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusSelect companyId={id} status={data.status} tier={data.tier} companyName={data.name} contact={data.reach.contact} call={data.reach.call} archived={data.archived} plainStages />
                {c && upcoming && (
                  <button type="button" onClick={advance} disabled={pending} className={btn("primary", "sm")} data-testid="peek-advance">
                    {pipelineStatusLabels[upcoming]}
                    <ArrowRight aria-hidden className="h-4 w-4" />
                  </button>
                )}
              </div>
              {c && (
                <p className={`text-sm font-semibold ${c.lateDays > 0 ? "text-red-600" : "text-slate-800"}`}>
                  {c.label}
                  {c.lateDays > 0 && ` · dépassé de ${c.lateDays} j`}
                </p>
              )}
              {c?.note && <p className="text-sm italic text-slate-500">{c.note}</p>}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className={sectionTitle}>Prochaines actions</h3>
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => setLogging(true)} className={btn("ghost", "sm")}>
                    J&apos;ai fait…
                  </button>
                  {data.canEdit && (
                    <button type="button" onClick={() => setOpen(open === "task" ? null : "task")} aria-expanded={open === "task"} className={btn("secondary", "sm")}>
                      Planifier
                    </button>
                  )}
                </span>
              </div>
              {open === "task" && <PlanTask companyId={id} contactId={data.contacts[0]?.id ?? null} onDone={reload} />}
              {data.tasks.length === 0 && open !== "task" && <p className="text-sm font-medium text-amber-700">Aucune action prévue.</p>}
              <ul className="flex flex-col gap-1.5">
                {data.tasks.map((t) => (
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
              <QuickNote companyId={id} onSaved={() => setVersion((v) => v + 1)} />
            </section>

            {c && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={sectionTitle}>Cycle</h3>
                  {data.canEdit && data.status !== "DEPLOYMENT" && (
                    <button type="button" onClick={() => setOpen(open === "plan" ? null : "plan")} aria-expanded={open === "plan"} className={btn("ghost", "sm")}>
                      Ajuster les dates{c.customized ? " · ajustées" : ""}
                    </button>
                  )}
                </div>
                {open === "plan" && <ClientPlanEditor companyId={id} fields={data.fields} note={c.note ?? ""} customized={c.customized} onDone={reload} />}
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
            )}

            {data.contacts.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className={sectionTitle}>Contacts</h3>
                <ul className="flex flex-col gap-2">
                  {data.contacts.map((p) => (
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
              <HistoryTimeline items={data.history} empty="Aucun échange pour l'instant." />
            </section>
          </div>
        )}
      </aside>
      {dialog && data && (
        <StatusChangeDialog
          companyId={id}
          companyName={data.name}
          status={dialog}
          onClose={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
      {logging && data && (
        <LogActionDialog
          companyId={id}
          companyName={data.name}
          status={data.status}
          tier={data.tier}
          contacts={data.contacts}
          defaultContactId={data.contacts[0]?.id ?? null}
          googleReady={data.googleReady}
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

/**
 * Aperçu d'une fiche, partout dans le CRM : un clic sur un lien vers une fiche ouvre ce panneau (?fiche=…) au lieu de quitter la page,
 * sans toucher à chaque liste. ⌘-clic ouvre toujours un onglet, Entrée ou l'icône ouvrent la fiche complète, Retour ferme le panneau.
 */
export function CompanyPeek() {
  const id = useSearchParams().get(PARAM);
  // Pas de rendu serveur : le panneau s'affiche dans document.body.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [hint, setHint] = useState<string | null>(null);
  const pushed = useRef(false);

  useEffect(() => {
    // Avant les liens eux-mêmes et la barre de progression : sur window, en capture.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("data-full-page") || link.closest("[data-company-peek]")) return;
      const target = companyOf(link);
      if (!target || window.location.pathname === `/companies/${target}`) return;
      e.preventDefault();
      e.stopPropagation();
      setHint(link.dataset.peekName ?? link.textContent?.trim().slice(0, 60) ?? null);
      const url = new URL(window.location.href);
      url.searchParams.set(PARAM, target);
      pushed.current = true;
      window.history.pushState(null, "", url);
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);

  const close = () => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete(PARAM);
    window.history.replaceState(null, "", url);
  };

  /** Fiche suivante ou précédente : dans l'ordre des fiches affichées sur la page. */
  const step = (delta: number) => {
    const ids = [...new Set([...document.querySelectorAll<HTMLAnchorElement>('main a[href^="/companies/"]')].map(companyOf).filter((x): x is string => !!x))];
    const next = ids[ids.indexOf(id ?? "") + delta];
    if (!next) return;
    setHint(null);
    const url = new URL(window.location.href);
    url.searchParams.set(PARAM, next);
    window.history.replaceState(null, "", url);
  };

  if (!id || !mounted) return null;
  return (
    <>
      <style>{`[data-company="${id}"] { background-color: var(--peek-row); }`}</style>
      <Panel key={id} id={id} hint={hint} onClose={close} onStep={step} />
    </>
  );
}
