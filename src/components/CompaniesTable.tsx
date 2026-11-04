"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { askConfirm } from "@/components/ConfirmDialog";
import { bulkAssignOwner, bulkDelete, bulkSetCms, bulkPlanTasks, bulkUpdateStatus, companyLinks, startProspectSession } from "@/app/actions";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { TierPill } from "@/components/TierPill";
import { DateField } from "@/components/DateFields";
import { StatusSelect } from "@/components/StatusSelect";
import { cleanHref, formatPhone, wwwHost } from "@/lib/format";
import { btn as button, field } from "@/lib/ui";
import { ChevronDown, Columns3, Globe, Mail, Phone, X } from "lucide-react";
import { LinkedinIcon } from "@/components/ChannelIcons";
import { isCompetitorTag, tagLabel } from "@/lib/competitors";
import { MAX_TABS, buildLinks, chromeCommand, isChromeBrowser, type OpenKind, type OpenLink } from "@/lib/openLinks";
import {
  calendarEntryTypeLabels,
  companyCmsLabels,
  STAGE_STATUSES,
  pipelineStatusLabels,
  statusName,
} from "@/lib/labels";
import type { CalendarEntryType, CompanyCms, CompanyRelevance, PipelineStatus } from "@/generated/prisma";

export type Row = {
  id: string;
  name: string;
  sector: string | null;
  city: string | null;
  department: string | null;
  score: number | null;
  revenue: number | null;
  status: PipelineStatus;
  contactName: string | null;
  contactRole: string | null;
  contactCount: number;
  contactPhone: string | null;
  contactEmail: string | null;
  assignedToName: string | null;
  assignedToId: string | null;
  website: string | null;
  linkedin: string | null;
  tags: string[];
  cms: CompanyCms | null;
  relevance: CompanyRelevance | null;
  /** Le prospect a au moins un email / un numéro utilisable (donne sa pastille : à contacter, à appeler, les deux, sans statut). */
  reachContact: boolean;
  reachCall: boolean;
  /** Dernier contact (appel, mail, rendez-vous ou message LinkedIn) et prochaine action prévue. */
  lastContact: { label: string; ago: string; day: string } | null;
  nextAction: { label: string; day: string; overdue: boolean; today: boolean } | null;
  /** Un 06/07, pas appelée aujourd'hui, pas eue au téléphone les 3 jours d'avant : ligne en vert. */
  toCall: boolean;
  tier: string | null;
};

/** Colonnes qu'on peut masquer (« Entreprise » et « Statut » restent toujours là). Le choix est gardé dans ce navigateur. */
const OPTIONAL_COLUMNS = [
  { key: "contact", label: "Contact principal" },
  { key: "site", label: "Site" },
  { key: "assignee", label: "Assigné" },
  { key: "sector", label: "Secteur" },
  { key: "city", label: "Ville" },
  { key: "revenue", label: "CA" },
  { key: "last", label: "Dernier contact" },
  { key: "next", label: "Prochaine action" },
] as const;
type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number]["key"];
const COLUMNS_KEY = "crm-company-columns";
const columnListeners = new Set<() => void>();
/** Par défaut, CA et Ville sont masqués (la ville s'affiche sous le secteur) : toute la ligne tient à l'écran. */
const DEFAULT_HIDDEN = JSON.stringify(["revenue", "city"]);
const readHidden = () => {
  try {
    return window.localStorage.getItem(COLUMNS_KEY) ?? DEFAULT_HIDDEN;
  } catch {
    return DEFAULT_HIDDEN;
  }
};
const subscribeHidden = (notify: () => void) => {
  columnListeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    columnListeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
};
function useHiddenColumns() {
  const raw = useSyncExternalStore(subscribeHidden, readHidden, () => DEFAULT_HIDDEN);
  const hidden = useMemo(() => {
    try {
      const list = JSON.parse(raw);
      return new Set<string>(Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  const toggle = (key: OptionalColumn) => {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    try {
      window.localStorage.setItem(COLUMNS_KEY, JSON.stringify([...next]));
    } catch {
      // Stockage indisponible : le choix vaut pour cette seule page.
    }
    columnListeners.forEach((l) => l());
  };
  return { hidden, toggle };
}

function ColumnPicker({ hidden, toggle }: { hidden: Set<string>; toggle: (key: OptionalColumn) => void }) {
  return (
    <details className="relative">
      <summary className={`${button("secondary", "sm")} cursor-pointer list-none`}>
        <Columns3 aria-hidden className="h-4 w-4" />
        Colonnes
        <ChevronDown aria-hidden className="h-4 w-4 text-slate-400" />
      </summary>
      <div className="absolute right-0 z-20 mt-1 flex min-w-[13rem] flex-col gap-0.5 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-lg">
        {OPTIONAL_COLUMNS.map((c) => (
          <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
            <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggle(c.key)} />
            {c.label}
          </label>
        ))}
        <p className="px-2 pt-1 text-xs text-slate-500">Entreprise et Statut restent toujours affichés.</p>
      </div>
    </details>
  );
}

export type UserOption = { id: string; displayName: string };

export type Column = { key: string; label: string; href: string; arrow: string };

const input = `${field} h-8`;
const btn = button("secondary", "sm");

function formatRevenue(n: number | null) {
  if (!n) return "—";
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} k€`;
  return `${n} €`;
}

/** Couleur de la pastille d'un responsable, propre à chaque membre de l'équipe (dans l'ordre de leur création). */
const ASSIGNEE_COLORS = ["bg-blue-900 text-white", "bg-violet-600 text-white", "bg-emerald-600 text-white", "bg-amber-600 text-white", "bg-rose-600 text-white", "bg-cyan-700 text-white"];

type OpenJob = {
  kind: OpenKind;
  /** Tous les liens de la sélection. */
  all: OpenLink[];
  opened: number;
  blocked: OpenLink[];
  rest: OpenLink[];
  missing: number;
  fallback: number;
  /** Navigateur autre que Chrome : rien n'est ouvert, on propose la commande pour Chrome. */
  nonChrome: boolean;
  /** Nouvel essai qui n'a ouvert qu'un onglet : les pop-ups ne sont toujours pas autorisés (Chrome n'en accepte qu'un par clic). */
  stillBlocked?: boolean;
};

export function CompaniesTable({
  rows,
  columns,
  total,
  filterQuery,
  users,
  canLaunch = false,
}: {
  rows: Row[];
  columns: Column[];
  total: number;
  filterQuery: string;
  users: UserOption[];
  /** Peut lancer une session de prospection avec la sélection (pas les profils restreints). */
  canLaunch?: boolean;
}) {
  const router = useRouter();
  const hiddenColumns = useHiddenColumns();
  const show = (key: OptionalColumn) => !hiddenColumns.hidden.has(key);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allResults, setAllResults] = useState(false);
  const [status, setStatus] = useState<PipelineStatus>("TO_CONTACT");
  const [assignee, setAssignee] = useState<string>(users[0]?.id ?? "");
  const [taskType, setTaskType] = useState<CalendarEntryType>("CALL");
  const [cms, setCms] = useState<CompanyCms | "">("PRESTASHOP");
  const planRef = useRef<HTMLDivElement>(null);
  const [perDay, setPerDay] = useState(25);
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [job, setJob] = useState<OpenJob | null>(null);
  const [copied, setCopied] = useState(false);

  const [cursor, setCursor] = useState(-1);
  // Clavier : ↑ ↓ ou J K pour se déplacer, Entrée pour ouvrir l'aperçu, X pour cocher.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const key = e.key.toLowerCase();
      const delta = key === "arrowdown" || key === "j" ? 1 : key === "arrowup" || key === "k" ? -1 : 0;
      if (delta) {
        e.preventDefault();
        const next = Math.max(0, Math.min(rows.length - 1, cursor + delta));
        setCursor(next);
        document.querySelector(`[data-company="${rows[next]?.id}"]`)?.scrollIntoView({ block: "nearest" });
      }
      const row = rows[cursor];
      if (!row) return;
      if (key === "enter" && t.tagName !== "BUTTON" && t.tagName !== "A") document.querySelector<HTMLAnchorElement>(`[data-company="${row.id}"] a[data-row-link]`)?.click();
      if (key === "x") toggle(row.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const pageIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const count = allResults ? total : selected.size;
  const target = () => (allResults ? { filter: filterQuery } : { ids: [...selected] });
  /** Lien qui affine la liste actuelle (tag, secteur, ville, responsable d'une ligne). */
  const narrow = (key: string, value: string) => {
    const params = new URLSearchParams(filterQuery);
    params.set(key, value);
    return `/companies?${params}`;
  };

  function toggle(id: string) {
    setAllResults(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllOnPage() {
    setAllResults(false);
    setSelected(allOnPage ? new Set() : new Set(pageIds));
  }

  function reset() {
    setSelected(new Set());
    setAllResults(false);
  }

  /** Ouvre un lot d'onglets : ceux que le navigateur bloque (pop-ups) sont gardés pour être rouverts après autorisation. */
  function openBatch(base: OpenJob, list: OpenLink[]) {
    const batch = list.slice(0, MAX_TABS);
    const rest = list.slice(MAX_TABS);
    const blocked: OpenLink[] = [];
    let opened = 0;
    for (const l of batch) {
      const w = window.open(l.url, "_blank");
      if (w) {
        opened++;
        try {
          w.opener = null;
        } catch {
          // sans importance
        }
      } else blocked.push(l);
    }
    setJob({ ...base, opened: base.opened + opened, blocked, rest, nonChrome: false, stillBlocked: base.blocked.length > 0 && blocked.length > 0 && opened <= 1 });
  }

  /**
   * Ouvre les pages web des entreprises cochées dans des onglets : leur site, ou leur page LinkedIn (session de recherche de numéros).
   * Sur Chrome, tout s'ouvre ; sur un autre navigateur (Safari), on propose la commande qui ouvre tout dans Chrome.
   */
  function openLinks(kind: OpenKind) {
    setMessage(null);
    setError(null);
    setCopied(false);
    setJob(null);
    const start = (links: OpenLink[], missing: number) => {
      if (links.length === 0) return setError(kind === "website" ? "Aucune des fiches sélectionnées n'a de site web." : "Aucune fiche à ouvrir.");
      const base: OpenJob = { kind, all: links, opened: 0, blocked: [], rest: [], missing, fallback: links.filter((l) => l.fallback).length, nonChrome: false };
      if (!isChromeBrowser(navigator.userAgent)) return setJob({ ...base, rest: links, nonChrome: true });
      openBatch(base, links);
    };
    const local = !allResults && [...selected].every((id) => rows.some((r) => r.id === id));
    if (local) {
      // Sélection visible à l'écran : tout se fait pendant le clic (les navigateurs n'aiment pas les onglets ouverts après coup).
      const { links, missing } = buildLinks(rows.filter((r) => selected.has(r.id)).map((r) => ({ id: r.id, name: r.name, website: r.website, linkedin: r.linkedin })), kind);
      start(links, missing);
      return;
    }
    startTransition(async () => {
      try {
        const r = await companyLinks(target(), kind);
        start(r.links, r.missing);
      } catch {
        setError("Échec : récupération des liens");
      }
    });
  }

  function copyChromeCommand(links: OpenLink[]) {
    navigator.clipboard
      .writeText(chromeCommand(links.map((l) => l.url)))
      .then(() => setCopied(true))
      .catch(() => setError("Impossible de copier : autorise l'accès au presse-papiers."));
  }

  /** Ouvre le cockpit sur les entreprises cochées (une tâche du canal est créée ou reprise pour chacune). */
  function launch(channel: "EMAIL" | "LINKEDIN" | "CALL") {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      try {
        const r = await startProspectSession(target(), channel);
        if (!r.ok) return setError(r.error);
        router.push(`/prospecter?canal=${r.channel}&session=${r.sessionId}`);
      } catch {
        setError("Échec : lancement de la session");
      }
    });
  }

  function run(label: string, fn: () => Promise<string>) {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      try {
        setMessage(await fn());
        reset();
      } catch {
        setMessage(`Échec : ${label}`);
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {count > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-sm">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-semibold text-slate-900">
              {count.toLocaleString("fr-FR")} fiche(s) sélectionnée(s)
              {allResults ? " (tous les résultats)" : ""}
            </span>
            {!allResults && allOnPage && total > selected.size && (
              <button className="font-semibold text-blue-800 hover:underline" onClick={() => setAllResults(true)}>
                Sélectionner les {total.toLocaleString("fr-FR")} résultats
              </button>
            )}
            <button className={`${button("ghost", "sm")} ml-auto`} onClick={reset}>
              <X aria-hidden className="h-4 w-4" />
              Tout désélectionner
            </button>
          </div>

          {canLaunch && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
              <span className="font-semibold text-slate-900">Démarrer une session</span>
              {(
                [
                  ["EMAIL", "Mails", "text-red-600", <Mail key="i" aria-hidden className="h-4 w-4" />],
                  ["LINKEDIN", "LinkedIn", "text-sky-700", <LinkedinIcon key="i" className="h-4 w-4" />],
                  ["CALL", "Cold calls", "text-violet-600", <Phone key="i" aria-hidden className="h-4 w-4" />],
                ] as const
              ).map(([channel, label, color, icon]) => (
                <button
                  key={channel}
                  type="button"
                  disabled={pending}
                  onClick={() => launch(channel)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-60"
                >
                  <span className={color}>{icon}</span>
                  {pending ? "…" : label}
                </button>
              ))}
              <span className="text-xs text-slate-600">
                Ouvre le cockpit sur ce lot, les plus pertinentes d&apos;abord{count > 200 ? " (200 entreprises maximum par session)" : ""}.
              </span>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-semibold text-slate-900">Ouvrir dans Chrome</span>
              <button type="button" disabled={pending} onClick={() => openLinks("website")} className={button("secondary", "sm")}>
                <Globe aria-hidden className="h-4 w-4" />
                Les sites web
              </button>
              <button type="button" disabled={pending} onClick={() => openLinks("linkedin")} className={button("secondary", "sm")}>
                <LinkedinIcon className="h-4 w-4" />
                Scraping téléphone · pages LinkedIn
              </button>
              <span className="text-xs text-slate-600">Un onglet par entreprise ({MAX_TABS} maximum à la fois).</span>
            </div>

            {job && (
              <div className="flex flex-col gap-2 text-sm">
                {job.nonChrome ? (
                  <>
                    <p className="text-emerald-950">
                      Tu n&apos;es pas sur Chrome : les {job.all.length} onglets s&apos;ouvriraient dans ce navigateur. Pour les ouvrir dans <strong>Chrome</strong>, copie la commande et
                      colle-la dans le Terminal (ou ouvre le CRM dans Chrome).
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => copyChromeCommand(job.all)} className="rounded-md bg-brand px-3.5 py-1.5 font-semibold text-on-brand hover:bg-brand-strong">
                        {copied ? "Commande copiée ✓" : "Copier la commande pour Chrome"}
                      </button>
                      <button type="button" onClick={() => openBatch({ ...job, nonChrome: false }, job.all)} className="rounded-md border border-black/15 bg-white px-3.5 py-1.5 font-medium hover:bg-slate-50">
                        Ouvrir quand même ici
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-emerald-950">
                      <strong>{job.opened}</strong> onglet{job.opened > 1 ? "s" : ""} ouvert{job.opened > 1 ? "s" : ""} sur {job.all.length}
                      {job.missing > 0 && ` · ${job.missing} fiche(s) sans site web ignorée(s)`}
                      {job.fallback > 0 && ` · ${job.fallback} sans page LinkedIn : recherche LinkedIn ouverte à la place`}.
                    </p>
                    {job.blocked.length > 0 && (
                      <div className={`flex flex-col gap-2.5 rounded-md border px-3 py-1.5 text-amber-950 ${job.stillBlocked ? "border-red-400 bg-red-50" : "border-amber-300 bg-amber-50"}`}>
                        <p className="font-semibold">
                          {job.stillBlocked
                            ? "Toujours bloqué : Chrome n'ouvre qu'un onglet par clic tant que les pop-ups ne sont pas autorisés pour le CRM."
                            : `Chrome n'a ouvert qu'un onglet : il a bloqué les ${job.blocked.length} autre${job.blocked.length > 1 ? "s" : ""} (blocage des pop-ups).`}
                        </p>
                        <ol className="list-decimal pl-5 flex flex-col gap-1">
                          <li>
                            Dans la barre d&apos;adresse de Chrome, à droite, clique sur l&apos;icône <strong>« pop-up bloqué »</strong> (une fenêtre avec une croix), puis sur
                            <strong> « Toujours autoriser les pop-ups et redirections de {window.location.origin} »</strong> et « Terminé ».
                          </li>
                          <li>
                            Icône absente ? Ouvre <strong>chrome://settings/content/popups</strong> dans Chrome et ajoute <strong>{window.location.origin}</strong> dans « Autorisés à envoyer des pop-ups ».{" "}
                            <button
                              type="button"
                              onClick={() => navigator.clipboard?.writeText("chrome://settings/content/popups").catch(() => {})}
                              className="underline"
                            >
                              Copier cette adresse
                            </button>
                          </li>
                          <li>Reviens ici et clique sur « Rouvrir les onglets bloqués » : tous s&apos;ouvrent d&apos;un coup.</li>
                        </ol>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openBatch({ ...job, opened: job.opened }, [...job.blocked, ...job.rest])}
                            className="rounded-md bg-amber-600 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-700"
                          >
                            Rouvrir les onglets bloqués
                          </button>
                          <button type="button" onClick={() => copyChromeCommand([...job.blocked, ...job.rest])} className="text-sm underline">
                            {copied ? "Commande copiée ✓" : "Ou : copier la commande Terminal (ouvre tout dans Chrome, sans rien autoriser)"}
                          </button>
                        </div>
                      </div>
                    )}
                    {job.blocked.length === 0 && job.rest.length > 0 && (
                      <button type="button" onClick={() => openBatch(job, job.rest)} className="self-start rounded-md bg-brand px-3.5 py-1.5 font-semibold text-on-brand hover:bg-brand-strong">
                        {job.rest.length === 1 ? "Ouvrir le dernier onglet" : `Ouvrir les ${Math.min(job.rest.length, MAX_TABS)} suivants (${job.rest.length} restants)`}
                      </button>
                    )}
                    <button type="button" onClick={() => copyChromeCommand(job.all)} className="self-start text-xs text-slate-600 underline">
                      {copied ? "Commande copiée ✓" : "Copier la commande Terminal pour Chrome"}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {canLaunch && (
          <div className="flex flex-wrap gap-x-6 gap-y-3 items-end">
            <div className="flex flex-wrap items-center gap-2">
              <select className={input} value={status} onChange={(e) => setStatus(e.target.value as PipelineStatus)}>
                <option value="TO_CONTACT">Prospect</option>
                {STAGE_STATUSES.map((s) => (
                  <option key={s} value={s}>{pipelineStatusLabels[s]}</option>
                ))}
              </select>
              <button
                className={btn}
                disabled={pending}
                onClick={() =>
                  run("changement de statut", async () => {
                    const r = await bulkUpdateStatus(target(), status);
                    return `${r.changed} fiche(s) passée(s) en « ${statusName(status)} ».`;
                  })
                }
              >
                Changer le statut
              </button>
            </div>

            {users.length > 0 && (
              <div className="flex items-center gap-2">
                <select className={input} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName}</option>
                  ))}
                  <option value="">Non assigné</option>
                </select>
                <button
                  className={btn}
                  disabled={pending}
                  onClick={() => {
                    const user = users.find((u) => u.id === assignee);
                    run("assignation", async () => {
                      const r = await bulkAssignOwner(target(), assignee || null);
                      return `${r.changed} fiche(s) assignée(s) à ${user ? user.displayName : "personne"}.`;
                    });
                  }}
                >
                  Assigner
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <select className={input} value={cms} onChange={(e) => setCms(e.target.value as CompanyCms | "")}>
                {Object.entries(companyCmsLabels).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
                <option value="">Aucune plateforme</option>
              </select>
              <button
                className={btn}
                disabled={pending}
                onClick={() =>
                  run("changement de plateforme", async () => {
                    const r = await bulkSetCms(target(), cms || null);
                    return `${r.changed} fiche(s) en « ${cms ? companyCmsLabels[cms] : "aucune plateforme"} ».`;
                  })
                }
              >
                Changer la plateforme
              </button>
            </div>

            <div ref={planRef} className="flex items-start gap-2 flex-wrap">
              <select className={input} value={taskType} onChange={(e) => setTaskType(e.target.value as CalendarEntryType)}>
                {Object.entries(calendarEntryTypeLabels).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              <DateField name="taskDate" required className={input} />
              <label className="flex items-center gap-1 text-xs">
                <input type="number" min={1} className={`${input} w-16`} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />
                / jour
              </label>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={skipWeekends} onChange={(e) => setSkipWeekends(e.target.checked)} />
                sans week-ends
              </label>
              <button
                className={btn}
                disabled={pending}
                onClick={() => {
                  const taskDate = planRef.current?.querySelector<HTMLInputElement>('input[name="taskDate"]')?.value ?? "";
                  if (!taskDate) return setError("Choisis la date de départ de la planification.");
                  run("planification", async () => {
                    const r = await bulkPlanTasks(target(), { type: taskType, date: taskDate, perDay, skipWeekends });
                    return `${r.created} tâche(s) planifiée(s) sur ${r.days} jour(s).${r.skipped ? ` ${r.skipped} entreprise(s) sans pertinence écartée(s) : à classer d'abord dans Tri.` : ""}${r.inCycle ? ` ${r.inCycle} déjà dans leur cycle de prospection (étape prévue) : laissées à leur rythme.` : ""}`;
                  });
                }}
              >
                Planifier
              </button>
            </div>

            <button
              className={button("danger", "sm")}
              disabled={pending}
              onClick={() => {
                askConfirm(`Mettre ${count.toLocaleString("fr-FR")} fiche(s) à la corbeille ? Elles restent récupérables 30 jours (Entreprises › Corbeille).`, { action: "Mettre à la corbeille" }).then((yes) => {
                  if (!yes) return;
                  run("suppression", async () => {
                    const r = await bulkDelete(target());
                    return `${r.deleted} fiche(s) mise(s) à la corbeille (récupérables 30 jours).`;
                  });
                });
              }}
            >
              Supprimer
            </button>
          </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      {message && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">{message}</p>}

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          <span className="font-semibold tabular-nums text-slate-900">{total.toLocaleString("fr-FR")}</span> résultat{total > 1 ? "s" : ""}
        </p>
        <span className="max-md:hidden">
          <ColumnPicker hidden={hiddenColumns.hidden} toggle={hiddenColumns.toggle} />
        </span>
      </div>
      <div className="overflow-auto rounded-xl border border-slate-200 bg-white md:max-h-[calc(100dvh-13rem)]">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Aucune entreprise pour ces filtres.</p>
        ) : (
          <table className="rows-as-cards w-full text-sm">
            <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-[var(--color-white)] text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="pl-4 pr-1 py-2 w-8">
                  <input type="checkbox" checked={allOnPage} onChange={toggleAllOnPage} aria-label="Tout sélectionner sur la page" />
                </th>
                {columns.slice(0, 1).map((c) => <Th key={c.key} c={c} />)}
                {columns.slice(-1).map((c) => <Th key={c.key} c={c} />)}
                {show("contact") && <th className="px-3 py-2 font-semibold">Contact principal</th>}
                {show("site") && <th className="px-3 py-2 font-semibold">Site</th>}
                {show("assignee") && <th className="px-3 py-2 font-semibold" title="Assigné à">Resp.</th>}
                {columns.slice(1, -1).map((c) => (show(c.key as OptionalColumn) ? <Th key={c.key} c={c} /> : null))}
                {show("last") && <th className="px-3 py-2 font-semibold whitespace-nowrap">Dernier contact</th>}
                {show("next") && <th className="px-3 py-2 font-semibold whitespace-nowrap">Prochaine action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => (
                <tr
                  key={r.id}
                  onClick={(e) => {
                    if (!(e.target as Element).closest("a, button, input, select, label")) e.currentTarget.querySelector<HTMLAnchorElement>("a[data-row-link]")?.click();
                  }}
                  onMouseEnter={() => setCursor(i)}
                  aria-selected={i === cursor || undefined}
                  title={r.toCall ? "Mobile (06/07) : pas appelée aujourd'hui, pas eue au téléphone ces 3 derniers jours" : undefined}
                  data-company={r.id}
                  data-to-call={r.toCall ? "1" : undefined}
                  className={`cursor-pointer transition-colors aria-selected:outline aria-selected:outline-1 aria-selected:-outline-offset-1 aria-selected:outline-slate-300 ${selected.has(r.id) || allResults ? "bg-blue-50" : r.toCall ? "bg-emerald-50 shadow-[inset_3px_0_0_0_var(--color-emerald-500)] hover:bg-emerald-100" : "hover:bg-slate-50"}`}
                >
                  <td className="pl-4 pr-1 py-1.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={allResults || selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Sélectionner ${r.name}`} />
                  </td>
                  <td className="max-w-[15rem] px-3 py-1.5">
                    <span className="flex items-center gap-2">
                      <Link href={`/companies/${r.id}`} data-row-link className="min-w-0 truncate font-semibold text-slate-900 hover:underline">{r.name}</Link>
                      <TierPill tier={r.tier} />
                    </span>
                    <div className="mt-0.5 flex items-center gap-x-2 overflow-hidden whitespace-nowrap" onClick={stop}>
                      <RelevanceSelect companyId={r.id} relevance={r.relevance} table />
                      {r.cms && <span className="text-xs font-medium text-slate-500">{companyCmsLabels[r.cms]}</span>}
                      {[...r.tags.filter(isCompetitorTag), ...r.tags.filter((t) => !isCompetitorTag(t))].slice(0, 2).map((tag) => (
                        <Link
                          key={tag}
                          href={narrow("tag", tag)}
                          title="Filtrer la liste sur ce tag"
                          className={
                            isCompetitorTag(tag)
                              ? "inline-flex h-5 items-center rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-900 hover:bg-amber-200"
                              : "inline-flex h-5 items-center rounded-full bg-slate-100 px-2 text-xs text-slate-600 hover:bg-slate-200"
                          }
                        >
                          {tagLabel(tag)}
                        </Link>
                      ))}
                      {r.tags.length > 2 && <span className="text-xs text-slate-500" title={r.tags.map(tagLabel).join(", ")}>+{r.tags.length - 2}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5" onClick={stop}>
                    <StatusSelect companyId={r.id} status={r.status} companyName={r.name} compact archived={r.relevance === "LOW"} contact={r.reachContact} call={r.reachCall} />
                  </td>
                  {show("contact") && (
                  <td className="max-w-[16rem] px-3 py-1.5 text-slate-600">
                    <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                      <span className="truncate">{r.contactName ?? "—"}</span>
                      {r.contactRole && <span className="min-w-0 truncate text-xs text-slate-500">{r.contactRole}</span>}
                      {r.contactCount > 1 && <span className="text-xs text-slate-500">+{r.contactCount - 1}</span>}
                    </span>
                    <span className="mt-0.5 flex items-center gap-3 whitespace-nowrap text-xs">
                      {r.contactPhone && (
                        <a href={`tel:${r.contactPhone.replace(/\s/g, "")}`} onClick={stop} className="flex items-center gap-1 font-semibold tabular-nums text-slate-900 hover:text-blue-800 hover:underline">
                          <Phone aria-hidden className="h-3 w-3 text-slate-500" />
                          {formatPhone(r.contactPhone)}
                        </a>
                      )}
                      {r.contactEmail && (
                        <a href={`mailto:${r.contactEmail}`} onClick={stop} className="flex min-w-0 items-center gap-1 font-medium text-slate-700 hover:text-blue-800 hover:underline" title={r.contactEmail}>
                          <Mail aria-hidden className="h-3 w-3 shrink-0 text-slate-500" />
                          <span className="truncate">{r.contactEmail}</span>
                        </a>
                      )}
                    </span>
                  </td>
                  )}
                  {show("site") && (
                  <td className="max-w-[8rem] truncate px-3 py-1.5 text-slate-600 whitespace-nowrap">
                    {r.website ? (
                      <a
                        href={cleanHref(r.website)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={stop}
                        className="text-blue-800 hover:underline"
                      >
                        {wwwHost(r.website)}
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  )}
                  {show("assignee") && (
                  <td className="px-3 py-1.5">
                    {r.assignedToName && r.assignedToId ? (
                      <Link
                        href={narrow("assignedTo", r.assignedToId)}
                        onClick={stop}
                        title={`Fiches de ${r.assignedToName}`}
                        aria-label={`Assigné à ${r.assignedToName}`}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${ASSIGNEE_COLORS[Math.max(0, users.findIndex((u) => u.id === r.assignedToId)) % ASSIGNEE_COLORS.length]}`}
                      >
                        {r.assignedToName.charAt(0).toUpperCase()}
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  )}
                  {show("sector") && (
                    <td className="max-w-[8rem] px-3 py-1.5 text-slate-600">
                      {r.sector ? (
                        <Link href={narrow("sector", r.sector)} onClick={stop} className="block truncate hover:text-slate-900 hover:underline" title={`Filtrer la liste sur ${r.sector}`}>
                          {r.sector}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {!show("city") && r.city && <span className="block truncate text-xs text-slate-500">{r.city}</span>}
                    </td>
                  )}
                  {show("city") && (
                  <td className="whitespace-nowrap px-3 py-1.5 text-slate-600">
                    {r.city ? (
                      <Link href={narrow("city", r.city)} onClick={stop} className="hover:text-slate-900 hover:underline" title="Filtrer la liste sur cette ville">
                        {r.city}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  )}
                  {show("revenue") && <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-600">{formatRevenue(r.revenue)}</td>}
                  {show("last") && (
                    <td className="px-3 py-1.5 whitespace-nowrap text-xs text-slate-600" title={r.lastContact?.day}>
                      {r.lastContact ? (
                        <>
                          <span className="font-medium text-slate-800">{r.lastContact.label}</span>
                          <span className="block text-slate-500">{r.lastContact.ago}</span>
                        </>
                      ) : (
                        <span className="text-slate-500">Jamais</span>
                      )}
                    </td>
                  )}
                  {show("next") && (
                    <td className="px-3 py-1.5 whitespace-nowrap text-xs">
                      {r.nextAction ? (
                        <span className={r.nextAction.overdue ? "font-semibold text-red-600" : r.nextAction.today ? "font-semibold text-sky-700" : "text-slate-600"}>
                          {r.nextAction.label}
                          <span className="block font-normal opacity-80">
                            {r.nextAction.overdue ? "En retard · " : r.nextAction.today ? "Aujourd'hui · " : ""}
                            {r.nextAction.day}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-500">Aucune</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Empêche un clic sur un menu ou un lien de la ligne d'ouvrir la fiche (et les fenêtres ouvertes depuis la ligne aussi). */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

function Th({ c }: { c: Column }) {
  return (
    <th className="px-3 py-2 font-semibold whitespace-nowrap">
      <Link href={c.href} className="inline-flex items-center gap-1 hover:text-slate-900">
        {c.label} <span className="text-slate-500">{c.arrow}</span>
      </Link>
    </th>
  );
}
