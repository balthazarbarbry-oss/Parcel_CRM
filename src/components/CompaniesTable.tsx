"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { bulkAssignOwner, bulkDelete, bulkPlanTasks, bulkUpdateStatus, companyLinks, startProspectSession } from "@/app/actions";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { DateField } from "@/components/DateFields";
import { StatusSelect } from "@/components/StatusSelect";
import { cleanHref, wwwHost } from "@/lib/format";
import { isCompetitorTag, tagLabel } from "@/lib/competitors";
import { MAX_TABS, buildLinks, chromeCommand, isChromeBrowser, type OpenKind, type OpenLink } from "@/lib/openLinks";
import {
  calendarEntryTypeLabels,
  companyCmsColors,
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
const readHidden = () => {
  try {
    return window.localStorage.getItem(COLUMNS_KEY) ?? "[]";
  } catch {
    return "[]";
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
  const raw = useSyncExternalStore(subscribeHidden, readHidden, () => "[]");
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
      <summary className="cursor-pointer list-none rounded-md border border-black/15 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
        Colonnes <span className="text-slate-400">▾</span>
      </summary>
      <div className="absolute right-0 z-20 mt-1 flex min-w-[13rem] flex-col gap-0.5 rounded-lg border border-black/10 bg-white p-2 text-sm shadow-lg">
        {OPTIONAL_COLUMNS.map((c) => (
          <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
            <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggle(c.key)} />
            {c.label}
          </label>
        ))}
        <p className="px-2 pt-1 text-[11px] text-slate-400">Entreprise et Statut restent toujours affichés.</p>
      </div>
    </details>
  );
}

export type UserOption = { id: string; displayName: string };

export type Column = { key: string; label: string; href: string; arrow: string };

const input = "border border-black/15 rounded-md px-2 py-1.5 text-sm bg-white";
const btn = "rounded-md bg-blue-950 text-white text-sm px-3 py-1.5 hover:bg-blue-900 disabled:opacity-50";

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
  const planRef = useRef<HTMLDivElement>(null);
  const [perDay, setPerDay] = useState(25);
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [job, setJob] = useState<OpenJob | null>(null);
  const [copied, setCopied] = useState(false);

  const pageIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const count = allResults ? total : selected.size;
  const target = () => (allResults ? { filter: filterQuery } : { ids: [...selected] });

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
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 flex flex-col gap-3 text-sm">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-medium">
              {count.toLocaleString("fr-FR")} fiche(s) sélectionnée(s)
              {allResults ? " (tous les résultats)" : ""}
            </span>
            {!allResults && allOnPage && total > selected.size && (
              <button className="underline text-blue-900" onClick={() => setAllResults(true)}>
                Sélectionner les {total.toLocaleString("fr-FR")} résultats
              </button>
            )}
            <button className="text-slate-600 underline ml-auto" onClick={reset}>
              Tout désélectionner
            </button>
          </div>

          {canLaunch && (
            <div className="flex items-center gap-3 flex-wrap rounded-lg border-2 border-violet-300 bg-violet-50 px-3 py-2.5">
              <span className="font-semibold text-violet-950">Lancer une session avec ces entreprises</span>
              {(
                [
                  ["EMAIL", "Mails", "bg-red-600 hover:bg-red-700"],
                  ["LINKEDIN", "LinkedIn", "bg-blue-950 hover:bg-blue-900"],
                  ["CALL", "Cold calls", "bg-violet-600 hover:bg-violet-700"],
                ] as const
              ).map(([channel, label, color]) => (
                <button
                  key={channel}
                  type="button"
                  disabled={pending}
                  onClick={() => launch(channel)}
                  className={`rounded-md text-white text-sm font-semibold px-3.5 py-1.5 disabled:opacity-60 ${color}`}
                >
                  {pending ? "…" : label}
                </button>
              ))}
              <span className="text-xs text-slate-600">
                Ouvre le cockpit sur ce lot, les plus pertinentes d&apos;abord{count > 200 ? " (200 entreprises maximum par session)" : ""}.
              </span>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-lg border-2 border-emerald-300 bg-emerald-50 px-3 py-2.5">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-semibold text-emerald-950">Ouvrir dans Chrome</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => openLinks("website")}
                className="rounded-md bg-emerald-700 text-white text-sm font-semibold px-3.5 py-1.5 hover:bg-emerald-800 disabled:opacity-60"
              >
                Les sites web
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => openLinks("linkedin")}
                className="rounded-md bg-blue-950 text-white text-sm font-semibold px-3.5 py-1.5 hover:bg-blue-900 disabled:opacity-60"
              >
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
                      <button type="button" onClick={() => copyChromeCommand(job.all)} className="rounded-md bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800">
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
                      <div className={`flex flex-col gap-2.5 rounded-md border px-3 py-2.5 text-amber-950 ${job.stillBlocked ? "border-red-400 bg-red-50" : "border-amber-300 bg-amber-50"}`}>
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
                      <button type="button" onClick={() => openBatch(job, job.rest)} className="self-start rounded-md bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800">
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

          <div className="flex flex-wrap gap-x-6 gap-y-3 items-end">
            <div className="flex items-center gap-2">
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
                    return `${r.created} tâche(s) planifiée(s) sur ${r.days} jour(s).`;
                  });
                }}
              >
                Planifier
              </button>
            </div>

            <button
              className="rounded-md border border-red-300 text-red-700 bg-white text-sm px-3 py-1.5 hover:bg-red-50 disabled:opacity-50"
              disabled={pending}
              onClick={() => {
                if (!confirm(`Supprimer définitivement ${count.toLocaleString("fr-FR")} fiche(s) et tout leur historique ?`)) return;
                run("suppression", async () => {
                  const r = await bulkDelete(target());
                  return `${r.deleted} fiche(s) supprimée(s).`;
                });
              }}
            >
              Supprimer
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      {message && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">{message}</p>}

      <div className="flex justify-end">
        <ColumnPicker hidden={hiddenColumns.hidden} toggle={hiddenColumns.toggle} />
      </div>
      <div className="rounded-lg border border-black/10 bg-white overflow-x-auto">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Aucune entreprise pour ces filtres.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="pl-4 pr-1 py-3 w-8">
                  <input type="checkbox" checked={allOnPage} onChange={toggleAllOnPage} aria-label="Tout sélectionner sur la page" />
                </th>
                {columns.slice(0, 1).map((c) => <Th key={c.key} c={c} />)}
                {show("contact") && <th className="px-3 py-3 font-medium">Contact principal</th>}
                {show("site") && <th className="px-3 py-3 font-medium">Site</th>}
                {show("assignee") && <th className="px-3 py-3 font-medium">Assigné</th>}
                {columns.slice(1, -1).map((c) => (show(c.key as OptionalColumn) ? <Th key={c.key} c={c} /> : null))}
                {show("last") && <th className="px-3 py-3 font-medium whitespace-nowrap">Dernier contact</th>}
                {show("next") && <th className="px-3 py-3 font-medium whitespace-nowrap">Prochaine action</th>}
                {columns.slice(-1).map((c) => <Th key={c.key} c={c} />)}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10">
              {rows.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => router.push(`/companies/${r.id}`)}
                  className={`cursor-pointer ${selected.has(r.id) || allResults ? "bg-blue-50" : "hover:bg-slate-50"}`}
                >
                  <td className="pl-4 pr-1 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={allResults || selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Sélectionner ${r.name}`} />
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/companies/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                    <div className="flex flex-wrap items-center gap-1 mt-1" onClick={stop}>
                      <RelevanceSelect companyId={r.id} relevance={r.relevance} table />
                      {r.cms && (
                        <span className={`rounded-full text-[10px] font-bold px-2 py-0.5 ${companyCmsColors[r.cms].bg} ${companyCmsColors[r.cms].text}`}>
                          {companyCmsLabels[r.cms]}
                        </span>
                      )}
                      {r.tags.map((tag) => (
                        <span
                          key={tag}
                          className={isCompetitorTag(tag) ? "rounded-full bg-amber-900 text-white text-[10px] font-bold px-2 py-0.5" : "rounded-full bg-slate-100 text-slate-600 text-[10px] px-2 py-0.5"}
                        >
                          {tagLabel(tag)}
                        </span>
                      ))}
                    </div>
                  </td>
                  {show("contact") && (
                  <td className="px-3 py-3 text-slate-600">
                    {r.contactName ? (
                      <>
                        {r.contactName}
                        {r.contactRole && <span className="block text-xs text-slate-400">{r.contactRole}</span>}
                        {r.contactCount > 1 && <span className="text-xs text-slate-400"> +{r.contactCount - 1}</span>}
                      </>
                    ) : "—"}
                  </td>
                  )}
                  {show("site") && (
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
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
                  <td className="px-3 py-3">
                    {r.assignedToName ? (
                      <span
                        title={r.assignedToName}
                        aria-label={`Assigné à ${r.assignedToName}`}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${ASSIGNEE_COLORS[Math.max(0, users.findIndex((u) => u.id === r.assignedToId)) % ASSIGNEE_COLORS.length]}`}
                      >
                        {r.assignedToName.charAt(0).toUpperCase()}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  )}
                  {show("sector") && <td className="px-3 py-3 text-slate-600">{r.sector ?? "—"}</td>}
                  {show("city") && (
                  <td className="px-3 py-3 text-slate-600">
                    {r.city ?? "—"}
                  </td>
                  )}
                  {show("revenue") && <td className="px-3 py-3 text-slate-600">{formatRevenue(r.revenue)}</td>}
                  {show("last") && (
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600" title={r.lastContact?.day}>
                      {r.lastContact ? (
                        <>
                          <span className="font-medium text-slate-800">{r.lastContact.label}</span>
                          <span className="block text-slate-400">{r.lastContact.ago}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">Jamais</span>
                      )}
                    </td>
                  )}
                  {show("next") && (
                    <td className="px-3 py-3 whitespace-nowrap text-xs">
                      {r.nextAction ? (
                        <span className={r.nextAction.overdue ? "font-semibold text-red-600" : r.nextAction.today ? "font-semibold text-sky-700" : "text-slate-600"}>
                          {r.nextAction.label}
                          <span className="block font-normal opacity-80">
                            {r.nextAction.overdue ? "En retard · " : r.nextAction.today ? "Aujourd'hui · " : ""}
                            {r.nextAction.day}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Aucune</span>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-3" onClick={stop}>
                    <StatusSelect companyId={r.id} status={r.status} companyName={r.name} compact archived={r.relevance === "LOW"} contact={r.reachContact} call={r.reachCall} />
                  </td>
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
    <th className="px-3 py-3 font-medium whitespace-nowrap">
      <Link href={c.href} className="hover:text-slate-900">
        {c.label} <span className="text-slate-400">{c.arrow}</span>
      </Link>
    </th>
  );
}
