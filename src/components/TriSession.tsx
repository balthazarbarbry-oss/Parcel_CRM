"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { triAddContact, triAddNote, triCompleteFiche, triDeleteCompany, triSetPappers, triNoMoreContacts, triRestoreCompany, triSaveContactDetail, triSetRelevance, triSetTier, type TriContact } from "@/app/actions";
import { CompetitorDialog } from "@/components/CompetitorDialog";
import { SectorSelect } from "@/components/CmsSelect";
import { CompanyFacts, type CompanyFactsData } from "@/components/ProspectInfo";
import { TRI_EMAILS, TRI_MOBILES, type TriMode } from "@/lib/triQueueShared";
import { isMobileNumber } from "@/lib/contactPlan";
import { TIERS, TIER_COLORS, TIER_HINTS, TIER_NAMES, personalMail, type Tier } from "@/lib/tierRules";
import { cleanHref, formatPhone, shortUrl, errorText } from "@/lib/format";
import { MailIcon, PhoneIcon } from "@/components/ChannelIcons";
import { StatusPill } from "@/components/StatusPill";
import { FILLED_LABELS, pappersPage, pappersSearch } from "@/lib/pappersLinks";
import { companyRelevanceColors, companyRelevanceLabels, reachOf, statusKey } from "@/lib/labels";
import type { CompanyRelevance, PipelineStatus } from "@/generated/prisma";
import type { Suggestion } from "@/lib/relevanceScore";

export type TriItem = {
  id: string;
  name: string;
  status: PipelineStatus;
  relevance: CompanyRelevance | null;
  facts: CompanyFactsData;
  /** Page LinkedIn de l'entreprise (fiche), si elle est connue. */
  linkedin: string | null;
  contacts: TriContact[];
  /** Concurrents déjà en place chez cette entreprise (Ask Dialog, iAdvize…). */
  competitors: string[];
  /** Secteur de la fiche (vide : à classer). */
  sector?: string | null;
  /** Pertinence suggérée par le score Parcel (fiches sans pertinence seulement). */
  suggestion?: Suggestion;
  /** Recherche Pappers / annuaire (onglet « À contacter ») : pas encore faite (null), SIREN trouvé, ou rien trouvé (à compléter à la main). */
  registry?: "found" | "none" | null;
  /** Mentions légales du site : pas encore lues (null), email ou téléphone trouvé, ou rien trouvé (à chercher à la main). */
  legal?: "found" | "none" | null;
  siren?: string | null;
};

type Entry = { item: TriItem; kind: "relevance" | "tier" | "deleted" | "nomore"; /** Pour une fiche supprimée : de quoi la remettre en place. */ snapshot?: string };
type Dir = "up" | "right" | "down" | "left";

const THRESHOLD = 110;
const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm w-full";

/** Geste → critère de pertinence : ↑ Extrêmement, → Très, ↓ Moyennement, ← Peu. */
const DIR_RELEVANCE: Record<Dir, CompanyRelevance> = { up: "EXTREMELY", right: "VERY", down: "MEDIUM", left: "LOW" };
// Verre teinté de la couleur du critère ; la suggestion de Parcel en plein (style, pas taille, pour le choix conseillé).
const RELEVANCE_ACTIONS: { relevance: CompanyRelevance; dir: Dir; arrow: string; key: string; tint: string; solid: string }[] = [
  { relevance: "EXTREMELY", dir: "up", arrow: "↑", key: "1", tint: "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100", solid: "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700" },
  { relevance: "VERY", dir: "right", arrow: "→", key: "2", tint: "border-lime-300 bg-lime-50 text-lime-900 hover:bg-lime-100", solid: "border-lime-500 bg-lime-400 text-slate-900 hover:bg-lime-500" },
  { relevance: "MEDIUM", dir: "down", arrow: "↓", key: "3", tint: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100", solid: "border-amber-500 bg-amber-400 text-slate-900 hover:bg-amber-500" },
  { relevance: "LOW", dir: "left", arrow: "←", key: "4", tint: "border-red-300 bg-red-50 text-red-800 hover:bg-red-100", solid: "border-red-600 bg-red-600 text-white hover:bg-red-700" },
];

function direction(dx: number, dy: number): Dir | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy < 0 ? "up" : "down";
}

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

const CONFIDENCE_LABELS = { high: "élevée", medium: "moyenne", low: "faible" } as const;

/** Ce que le score Parcel propose pour la fiche, avec le détail : le niveau n'est jamais appliqué sans ton geste. */
function SuggestionBanner({ s }: { s: Suggestion }) {
  return (
    <div data-suggestion={s.reviewOnly ? "REVIEW" : s.level} className={`rounded-xl border px-4 py-2.5 text-sm ${s.reviewOnly ? "border-slate-200 bg-slate-50 text-slate-700" : "border-amber-200 bg-amber-50 text-amber-950"}`}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-semibold">Suggestion Parcel : {s.reviewOnly ? "à vérifier" : companyRelevanceLabels[s.level]}</span>
        <span className="font-bold tabular-nums">{s.score}/100</span>
        <span className="text-xs opacity-70">confiance {CONFIDENCE_LABELS[s.confidence]}</span>
        
      </p>
      <p className="text-xs opacity-80">
        Secteur {s.parts.sector}/40 · Catalogue {s.parts.catalogue}/25 · Trafic {s.parts.traffic}/25 · Maturité {s.parts.maturity}/10
      </p>
      {s.estimated.length > 0 && <p className="text-xs opacity-80">Estimé faute de mieux : {s.estimated.join(" ; ")}</p>}
      {s.missing.length > 0 && <p className="text-xs opacity-80">Données manquantes (comptées au plus bas) : {s.missing.join(", ")}</p>}
      {s.notes.map((n) => (
        <p key={n} className="text-xs opacity-80">
          • {n}
        </p>
      ))}
    </div>
  );
}

function Counter({ label, n, target }: { label: string; n: number; target: number }) {
  const ok = n >= target;
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-bold tabular-nums ${ok ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
      {label} {Math.min(n, 99)}/{target}
      {ok && " ✓"}
    </span>
  );
}

/** Ajout rapide d'un numéro, d'un email ou d'un profil LinkedIn à un contact déjà là. */
function QuickField({ onSave, placeholder, label }: { onSave: (value: string) => Promise<string | null | void>; placeholder: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open) {
    return (
      <>
        <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-dashed border-black/25 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
          + {label}
        </button>
        {warning && <span className="text-xs font-medium text-amber-700">Attention : {warning}</span>}
      </>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          try {
            setWarning((await onSave(value)) ?? null);
            setValue("");
            setOpen(false);
          } catch (err) {
            setError(errorText(err, "Échec"));
          }
        });
      }}
    >
      <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={label} className="w-48 rounded-md border border-black/15 px-2 py-1 text-xs" />
      <button disabled={pending || !value.trim()} className="rounded-md bg-brand px-2.5 py-1 text-xs font-semibold text-on-brand disabled:opacity-50">
        {pending ? "…" : "OK"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-slate-500 hover:underline">
        Annuler
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </form>
  );
}

/**
 * Tri des fiches une par une, au geste : glisse la carte (ou touches / boutons) pour choisir la pertinence,
 * ou complète les contacts. Chaque geste est enregistré tout de suite, sans recharger la page, et s'annule.
 */
const warn = "rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900";

/**
 * Résultats sur la carte « À contacter » : mentions légales du site (contact « Contact ») puis Pappers / annuaire.
 * Rien trouvé = à compléter à la main, signalé en orange.
 */
/** Lien Pappers (ou SIREN) trouvé à la main : la fiche se remplit depuis l'annuaire. */
function PappersForm({ onSubmit }: { onSubmit: (input: string) => Promise<string | null> }) {
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startPending] = useTransition();
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2"
      data-testid="pappers-form"
      onSubmit={(e) => {
        e.preventDefault();
        startPending(async () => {
          try {
            const warning = await onSubmit(value);
            setMsg(warning ? { ok: false, text: warning } : { ok: true, text: "Fiche remplie depuis l'annuaire" });
            setValue("");
          } catch (err) {
            setMsg({ ok: false, text: errorText(err, "Lien non reconnu") });
          }
        });
      }}
    >
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Coller le lien Pappers (ou le SIREN)" aria-label="Lien Pappers ou SIREN" className={`${field} min-w-0 flex-1 py-1.5`} />
      <button disabled={pending || !value.trim()} className="rounded-md bg-brand px-3 py-1.5 text-xs font-bold text-on-brand hover:bg-brand-strong disabled:opacity-50">
        {pending ? "Remplissage…" : "Remplir la fiche"}
      </button>
      {msg && <span className={`w-full text-xs ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</span>}
    </form>
  );
}

function CompletionNote({ item, result, onPappers }: { item: TriItem; result?: string[] | "error"; onPappers: (input: string) => Promise<string | null> }) {
  if (item.legal == null || item.registry == null)
    return (
      <p className="text-xs text-slate-500" role="status">
        {result === "error" ? "Recherche impossible pour l'instant (nouvel essai au prochain passage)." : "Lecture des mentions légales et recherche Pappers en cours…"}
      </p>
    );
  const added = Array.isArray(result) ? result.map((f) => FILLED_LABELS[f] ?? (f.startsWith("dirigeant") ? f : null)).filter(Boolean) : [];
  return (
    <div className="flex flex-col gap-1.5">
      {item.legal === "none" ? (
        <p data-testid="legal-none" className={warn}>
          <span className="font-semibold">Mentions légales : aucun email ni téléphone trouvé</span> — à chercher à la main
          {item.facts.companyWebsite && (
            <>
              {" "}
              sur{" "}
              <a href={cleanHref(item.facts.companyWebsite)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                le site ↗
              </a>
            </>
          )}
          .
        </p>
      ) : (
        <p data-testid="legal-found" className="text-xs text-slate-500">
          ✓ Mentions légales : {Array.isArray(result) && result.includes("contact") ? "contact « Contact » ajouté (email / numéro généraux)" : "coordonnées générales déjà sur la fiche"}
        </p>
      )}
      {item.registry === "none" ? (
        <div data-testid="registry-none" className={warn}>
          <span className="font-semibold">Pappers : rien trouvé</span> — fiche à compléter à la main (SIREN, dirigeant).{" "}
          <a href={pappersSearch(item.name)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            Chercher sur Pappers ↗
          </a>
          <PappersForm onSubmit={onPappers} />
        </div>
      ) : (
        <div data-testid="registry-found" className="text-xs text-slate-500">
          ✓ Pappers : SIREN {item.siren}
          {added.length ? ` · ajouté : ${added.join(", ")}` : ""} ·{" "}
          <a href={pappersSearch(item.siren ?? item.name)} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-700">
            voir ↗
          </a>
          {/* Mauvaise entreprise retrouvée : on corrige avec le bon lien Pappers. */}
          <details className="mt-1">
            <summary className="cursor-pointer hover:text-slate-700">Pas la bonne entreprise ? Coller le bon lien Pappers</summary>
            <PappersForm onSubmit={onPappers} />
          </details>
        </div>
      )}
    </div>
  );
}

export function TriSession({ mode, items, total, competitorOptions, sectors = [], canDelete = false }: { mode: TriMode; items: TriItem[]; total: number; competitorOptions: string[]; sectors?: string[]; canDelete?: boolean }) {
  const [queue, setQueue] = useState<TriItem[]>(items);
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Fiche dont la suppression attend « Supprimer quand même » (elle a déjà eu un échange). */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, startAdding] = useTransition();
  const start = useRef<{ x: number; y: number } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [initial] = useState(items.length);
  const [showCompetitors, setShowCompetitors] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noting, startNoting] = useTransition();

  const current = queue[0] ?? null;
  const done = initial - queue.length;

  // « À contacter » : mentions légales puis Pappers / annuaire sur la fiche affichée et les deux suivantes (déjà prêtes quand on y arrive), une fois par fiche.
  const started = useRef(new Set<string>());
  const [lookups, setLookups] = useState<Record<string, string[] | "error">>({});
  const [bulk, setBulk] = useState(false);
  const lookup = useCallback((id: string): Promise<void> => {
    if (started.current.has(id)) return Promise.resolve();
    started.current.add(id);
    return triCompleteFiche(id).then(
      (r) => {
        setQueue((q) => q.map((c) => (c.id === id ? { ...c, registry: r.registry, legal: r.legal, siren: r.siren, sector: r.sector, contacts: r.contacts, facts: { ...c.facts, ...r.facts } } : c)));
        setLookups((l) => ({ ...l, [id]: r.filled }));
      },
      () => setLookups((l) => ({ ...l, [id]: "error" }))
    );
  }, []);
  /** Lien Pappers collé à la main : SIREN enregistré, fiche remplie depuis l'annuaire ; renvoie l'avertissement éventuel. */
  async function applyPappers(id: string, input: string) {
    const r = await triSetPappers(id, input);
    setQueue((q) => q.map((c) => (c.id === id ? { ...c, registry: r.registry, legal: r.legal, siren: r.siren, sector: r.sector, contacts: r.contacts, facts: { ...c.facts, ...r.facts } } : c)));
    setLookups((l) => ({ ...l, [id]: r.filled }));
    return r.warning;
  }
  const pending = (c: TriItem) => c.registry == null || c.legal == null;
  const upcoming = mode === "contacts" ? queue.slice(0, 3).filter(pending).map((c) => c.id).join(",") : "";
  useEffect(() => {
    for (const id of upcoming.split(",").filter(Boolean)) void lookup(id);
  }, [upcoming, lookup]);
  const unchecked = mode === "contacts" ? queue.filter((c) => pending(c) && lookups[c.id] !== "error").length : 0;

  /** Toute la sélection (filtres pertinence, secteur…) : 3 recherches à la fois. */
  async function completeAll() {
    setBulk(true);
    const ids = queue.filter(pending).map((c) => c.id);
    const next = (): Promise<void> => {
      const id = ids.shift();
      return id ? lookup(id).then(next) : Promise.resolve();
    };
    await Promise.all([next(), next(), next()]);
    setBulk(false);
  }
  const dir = drag.active ? direction(drag.x, drag.y) : null;

  function patchCurrent(id: string, fn: (contacts: TriContact[]) => TriContact[]) {
    setQueue((q) => q.map((c) => (c.id === id ? { ...c, contacts: fn(c.contacts) } : c)));
  }

  function patchItem(id: string, patch: (item: TriItem) => TriItem) {
    setQueue((q) => q.map((c) => (c.id === id ? patch(c) : c)));
  }

  function saveNote() {
    if (!current) return;
    const id = current.id;
    setNoteError(null);
    startNoting(async () => {
      try {
        const notes = await triAddNote(id, noteText);
        patchItem(id, (c) => ({ ...c, facts: { ...c.facts, companyNotes: notes } }));
        setNoteText("");
        setNoteOpen(false);
      } catch (e) {
        setNoteError(errorText(e, "Note impossible"));
      }
    });
  }

  function decide(relevance: CompanyRelevance) {
    if (!current || mode !== "relevance") return;
    const item = current;
    setError(null);
    setQueue((q) => q.filter((c) => c.id !== item.id));
    setHistory((h) => [{ item, kind: "relevance" as const }, ...h]);
    triSetRelevance(item.id, relevance).catch((e) => {
      setError(errorText(e, "Enregistrement impossible"));
      setQueue((q) => [item, ...q]);
      setHistory((h) => h.filter((x) => x.item.id !== item.id));
    });
  }

  /** Onglet Tier : le Tier lu sur Pappers, choisi à la main (il n'est plus recalculé). */
  function chooseTier(tier: Tier) {
    if (!current || mode !== "tier") return;
    const item = current;
    setError(null);
    setQueue((q) => q.filter((c) => c.id !== item.id));
    setHistory((h) => [{ item, kind: "tier" as const }, ...h]);
    triSetTier(item.id, tier).catch((e) => {
      setError(errorText(e, "Enregistrement impossible"));
      setQueue((q) => [item, ...q]);
      setHistory((h) => h.filter((x) => x.item.id !== item.id));
    });
  }

  /**
   * « Site inexistant » : la fiche est supprimée tout de suite (et se remet en place avec « Annuler »). Une fiche qui a déjà eu un échange
   * revient avec « Supprimer quand même ».
   */
  function removeCompany(force = false) {
    if (!current || !canDelete) return;
    const item = current;
    setError(null);
    setConfirmDelete(null);
    setQueue((q) => q.filter((c) => c.id !== item.id));
    setHistory((h) => [{ item, kind: "deleted" as const }, ...h]);
    triDeleteCompany(item.id, force)
      .then((r) => {
        if (r.ok) setHistory((h) => h.map((x) => (x.item.id === item.id && x.kind === "deleted" ? { ...x, snapshot: r.snapshot } : x)));
        else {
          if (r.confirm) setConfirmDelete(item.id);
          throw new Error(r.error);
        }
      })
      .catch((e) => {
        setError(errorText(e, "Suppression impossible"));
        setQueue((q) => [item, ...q]);
        setHistory((h) => h.filter((x) => !(x.item.id === item.id && x.kind === "deleted")));
      });
  }

  /**
   * « Terminé » : la fiche part en prospection avec ses contacts actuels et sort de « À contacter » pour de bon, même s'il lui manque
   * des contacts (« Annuler » la remet). Elle y revient seulement si une adresse mail est plus tard retirée (mail non remis).
   */
  function finish() {
    if (!current || mode !== "contacts") return;
    const item = current;
    setError(null);
    setQueue((q) => q.filter((c) => c.id !== item.id));
    setHistory((h) => [{ item, kind: "nomore" as const }, ...h]);
    triNoMoreContacts(item.id).catch((e) => {
      setError(errorText(e, "Enregistrement impossible"));
      setQueue((q) => [item, ...q]);
      setHistory((h) => h.filter((x) => !(x.item.id === item.id && x.kind === "nomore")));
    });
  }

  function pass() {
    setQueue((q) => (q.length > 1 ? [...q.slice(1), q[0]] : q));
  }

  function undo() {
    const last = history[0];
    if (!last) return;
    if (last.kind === "deleted" && !last.snapshot) return void setError("Suppression en cours : réessaie dans un instant");
    setHistory((h) => h.slice(1));
    setQueue((q) => [last.item, ...q]);
    if (last.kind === "deleted" && last.snapshot) {
      triRestoreCompany(last.snapshot).catch((e) => {
        setError(errorText(e, "Annulation impossible"));
        setQueue((q) => q.filter((c) => c.id !== last.item.id));
      });
    }
    if (last.kind === "relevance") triSetRelevance(last.item.id, last.item.relevance ?? "").catch((e) => setError(errorText(e, "Annulation impossible")));
    if (last.kind === "tier") triSetTier(last.item.id, "").catch((e) => setError(errorText(e, "Annulation impossible")));
    if (last.kind === "nomore") triNoMoreContacts(last.item.id, false).catch((e) => setError(errorText(e, "Annulation impossible")));
  }

  // Les raccourcis clavier voient toujours l'état courant sans se réinscrire à chaque geste.
  const blocked = showCompetitors || noteOpen;
  const site = current?.facts.companyWebsite ? cleanHref(current.facts.companyWebsite) : null;
  // Page LinkedIn de l'entreprise ; sans elle, la recherche LinkedIn sur son nom (un clic pour la retrouver).
  const linkedinKnown = !!current?.linkedin?.trim();
  const linkedinHref = current ? (linkedinKnown ? cleanHref(current.linkedin!) : `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(current.name)}`) : null;
  const suggested = current?.suggestion && !current.suggestion.reviewOnly ? current.suggestion.level : null;
  const pappersHref = current ? (current.siren ? pappersPage(current.siren) : pappersSearch(current.name)) : null;
  const latest = useRef({ decide, chooseTier, finish, pass, undo, mode, blocked, site, linkedinHref, pappersHref, suggested });
  useEffect(() => {
    latest.current = { decide, chooseTier, finish, pass, undo, mode, blocked, site, linkedinHref, pappersHref, suggested };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const h = latest.current;
      if (h.blocked) return; // pop-up ou note ouverts : les touches ne trient pas la fiche
      const k = e.key;
      if (k === "z" || k === "Z" || k === "Backspace") return void (e.preventDefault(), h.undo());
      if (k === "s" || k === "S" || k === " ") return void (e.preventDefault(), h.pass());
      if ((k === "o" || k === "O") && h.site) return void (e.preventDefault(), window.open(h.site, "_blank", "noopener"));
      if ((k === "l" || k === "L") && h.linkedinHref) return void (e.preventDefault(), window.open(h.linkedinHref, "_blank", "noopener"));
      if (h.mode === "relevance") {
        const byKey = RELEVANCE_ACTIONS.find((a) => a.key === k);
        const byArrow = k.startsWith("Arrow") ? DIR_RELEVANCE[k.slice(5).toLowerCase() as Dir] : undefined;
        const r = byKey?.relevance ?? byArrow;
        if (r) return void (e.preventDefault(), h.decide(r));
        if (k === "Enter" && h.suggested) return void (e.preventDefault(), h.decide(h.suggested));
      } else if (h.mode === "tier") {
        if (k === "Enter" && h.pappersHref) return void (e.preventDefault(), window.open(h.pappersHref, "_blank", "noopener"));
        const tier = TIERS[Number(k) - 1];
        if (tier) return void (e.preventDefault(), h.chooseTier(tier));
        if (k === "ArrowLeft") return void (e.preventDefault(), h.pass());
      } else {
        if (k === "ArrowRight" || k === "n" || k === "N") return void (e.preventDefault(), h.finish());
        if (k === "ArrowLeft") return void (e.preventDefault(), h.pass());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Au doigt, le geste peut commencer sur un lien ou un bouton (le titre couvre presque toute la carte) ; si la carte a bougé, le clic qui suit est annulé.
  const dragged = useRef(false);
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    const blocked = e.pointerType === "touch" ? "input, textarea, select, form" : "a, button, input, textarea, select, form";
    if (target.closest(blocked)) return;
    dragged.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Certains navigateurs refusent la capture : le glisser fonctionne quand même tant que le pointeur reste sur la carte.
    }
    setDrag({ x: 0, y: 0, active: true });
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (Math.max(Math.abs(x), Math.abs(y)) > 12) dragged.current = true;
    setDrag({ x, y, active: true });
  }
  function onPointerUp() {
    const s = start.current;
    start.current = null;
    const d = drag.active ? direction(drag.x, drag.y) : null;
    const far = Math.max(Math.abs(drag.x), Math.abs(drag.y)) >= THRESHOLD;
    setDrag({ x: 0, y: 0, active: false });
    if (!s || !d || !far) return;
    if (mode === "relevance") decide(DIR_RELEVANCE[d]);
    else if (d === "right") finish();
    else if (d === "left") pass();
  }
  /** Le navigateur reprend le geste (défilement, appel système) : on rend la carte sans rien décider. */
  function onPointerCancel() {
    start.current = null;
    dragged.current = false;
    setDrag({ x: 0, y: 0, active: false });
  }

  if (!current) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-2xl border border-black/10 bg-white p-10 text-center shadow-sm">
        <h2 className="text-xl font-bold">{initial === 0 ? "Rien à trier avec ces filtres" : "Tri terminé"}</h2>
        <p className="text-sm text-slate-600">
          {initial === 0
            ? mode === "relevance"
              ? "Toutes les fiches de cette sélection ont déjà un critère de pertinence."
              : mode === "tier"
                ? "Toutes les fiches de cette sélection ont déjà un CA ou un Tier."
              : `Toutes les fiches de cette sélection ont déjà au moins ${TRI_EMAILS} emails et ${TRI_MOBILES} mobile 06/07.`
            : total > initial
              ? `${done} fiche(s) traitée(s). Il en reste ${total - initial} dans cette sélection : recharge pour charger la suite.`
              : `${done} fiche(s) traitée(s).`}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {history.length > 0 && (
            <button type="button" onClick={undo} className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium hover:bg-slate-50">
              ↶ Annuler la dernière
            </button>
          )}
          <Link href={mode === "contacts" ? "/tri" : "/tri?mode=contacts"} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
            {mode === "contacts" ? "Passer au tri de pertinence" : "Passer à « À contacter »"}
          </Link>
          {total > initial && (
            <button type="button" onClick={() => window.location.reload()} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
              Charger la suite
            </button>
          )}
        </div>
      </div>
    );
  }

  const mobiles = current.contacts.reduce((n, c) => n + c.phones.filter(isMobileNumber).length, 0);
  const emails = new Set(current.contacts.flatMap((c) => c.emails.map((m) => m.trim().toLowerCase()))).size;
  // Statut affiché : calculé d'après les coordonnées (il change dès qu'on ajoute un email ou un numéro).
  const statusOf = statusKey(
    { status: current.status, relevance: current.relevance },
    reachOf(current.contacts.map((c) => ({ email: c.emails[0], email2: c.emails[1], phone: c.phones[0], phone2: c.phones[1], stoppedChannels: c.stopped })))
  );
  const dragging = drag.active && (drag.x !== 0 || drag.y !== 0);

  const overlay: Record<Dir, { text: string; className: string }> =
    mode === "relevance"
      ? {
          up: { text: "↑ Extrêmement", className: "bg-emerald-500 text-white" },
          right: { text: "Très →", className: "bg-lime-400 text-slate-900" },
          down: { text: "↓ Moyennement", className: "bg-amber-400 text-slate-900" },
          left: { text: "← Peu (hors pipeline)", className: "bg-red-500 text-white" },
        }
      : {
          up: { text: "", className: "" },
          down: { text: "", className: "" },
          right: { text: mode === "tier" ? "" : "Terminé →", className: "bg-emerald-500 text-white" },
          left: { text: "← Passer", className: "bg-slate-500 text-white" },
        };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all" style={{ width: `${initial ? (done / initial) * 100 : 0}%` }} />
        </div>
        <span className="text-sm font-medium tabular-nums text-slate-600">
          {queue.length} restante{queue.length > 1 ? "s" : ""}
          {total > initial ? ` · ${total} au total` : ""}
        </span>
      </div>
      {unchecked > 3 && (
        <button
          type="button"
          onClick={completeAll}
          disabled={bulk}
          data-testid="registry-bulk"
          className="self-start rounded-md border border-black/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {bulk ? `Mentions légales et Pappers… ${unchecked} restante(s)` : `Compléter les ${unchecked} fiches de cette sélection (mentions légales + Pappers)`}
        </button>
      )}

      <div
        className="relative"
        style={{
          transform: dragging ? `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 25}deg)` : undefined,
          transition: drag.active ? "none" : "transform 0.2s ease",
        }}
      >
        {dir && overlay[dir].text && (
          <span className={`pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full px-5 py-2 text-base font-bold shadow-lg ${overlay[dir].className}`}>
            {overlay[dir].text}
          </span>
        )}
        <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-md">
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onClickCapture={(e) => {
              if (dragged.current) {
                e.preventDefault();
                e.stopPropagation();
                dragged.current = false;
              }
            }}
            className="touch-none cursor-grab select-none active:cursor-grabbing"
          >
            <div className="flex flex-col gap-2 border-b border-black/5 px-6 pb-4 pt-6">
              {/* Titre (lien vers la fiche complète) et pertinence à sa droite ; dessous l'état, le secteur et la plateforme ; puis le site. */}
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-2xl font-bold tracking-tight text-slate-900">
                  <Link href={`/companies/${current.id}`} target="_blank" title="Ouvrir la fiche complète" className="hover:text-blue-800 hover:underline">
                    {current.name}
                  </Link>
                </h2>
                {current.relevance && (
                  <span className={`mt-1 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${companyRelevanceColors[current.relevance].bg} ${companyRelevanceColors[current.relevance].text}`}>
                    {companyRelevanceLabels[current.relevance]}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill k={statusOf} compact />
                {/* Secteur choisi d'un clic : les fiches restées sans secteur se classent ici. */}
                <SectorSelect key={`sector-${current.id}`} companyId={current.id} sector={current.sector ?? null} sectors={sectors} />
                {current.facts.companyCms && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{current.facts.companyCms}</span>}
              </div>
              {mode === "contacts" && <CompletionNote item={current} result={lookups[current.id]} onPappers={(input) => applyPappers(current.id, input)} />}
              <div className="flex flex-wrap items-center gap-2">
                {current.facts.companyWebsite && (
                  <a
                    href={cleanHref(current.facts.companyWebsite)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ouvrir le site"
                    className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 shadow-sm hover:bg-slate-50"
                  >
                    {shortUrl(current.facts.companyWebsite)} ↗<span className="text-xs font-medium opacity-70">O</span>
                  </a>
                )}
                {linkedinHref && (
                  <a
                    href={linkedinHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="tri-company-linkedin"
                    title={linkedinKnown ? "Ouvrir la page LinkedIn de l'entreprise" : "Pas de page LinkedIn enregistrée : chercher l'entreprise sur LinkedIn"}
                    className={`inline-flex w-fit items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-bold shadow-sm ${linkedinKnown ? "border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100" : "border border-dashed border-sky-400 bg-white text-sky-800 hover:bg-sky-50"}`}
                  >
                    in {linkedinKnown ? "LinkedIn" : "Chercher sur LinkedIn"} ↗<span className="text-xs font-medium opacity-70">L</span>
                  </a>
                )}
                {mode === "tier" && pappersHref && (
                  <a
                    href={pappersHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="tri-pappers"
                    title="Ouvrir la recherche Pappers"
                    className="inline-flex w-fit items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-bold text-on-brand shadow-sm"
                  >
                    {current.siren ? "Voir sur Pappers" : "Chercher sur Pappers"} ↗
                  </a>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCompetitors(true)}
                  aria-pressed={current.competitors.length > 0}
                  className={`inline-flex items-center gap-2 rounded-lg border-2 px-3.5 py-2 text-sm font-bold transition-colors ${
                    current.competitors.length > 0
                      ? "border-brand bg-brand text-on-brand hover:bg-brand-strong"
                      : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded border-2 text-xs ${current.competitors.length > 0 ? "border-on-brand bg-on-brand text-brand" : "border-slate-400 bg-white"}`}>
                    {current.competitors.length > 0 ? "✓" : ""}
                  </span>
                  {current.competitors.length > 0 ? `Concurrent : ${current.competitors.join(", ")}` : "Utilise un concurrent"}
                </button>
                <button
                  type="button"
                  onClick={() => setNoteOpen((v) => !v)}
                  className="rounded-md border border-black/15 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
                >
                  Note
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => removeCompany()}
                    title="Le site n'existe pas : supprimer cette fiche (annulable)"
                    className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    Supprimer (site inexistant)
                  </button>
                )}
              </div>
              {noteOpen && (
                <form
                  className="mt-1 flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveNote();
                  }}
                >
                  <textarea
                    autoFocus
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        saveNote();
                      }
                      if (e.key === "Escape") setNoteOpen(false);
                    }}
                    rows={2}
                    placeholder="Une info utile sur cette entreprise…"
                    className="w-full rounded-md border border-black/15 bg-white px-3 py-2 text-sm"
                  />
                  {noteError && <p className="text-xs font-medium text-red-600">{noteError}</p>}
                  <div className="flex items-center gap-3">
                    <button disabled={noting || !noteText.trim()} className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
                      {noting ? "…" : "Ajouter la note"}
                    </button>
                    <button type="button" onClick={() => setNoteOpen(false)} className="text-xs text-slate-500 hover:underline">
                      Annuler
                    </button>
                  </div>
                </form>
              )}
            </div>
            <div className="p-4">
              <CompanyFacts data={{ ...current.facts, companyWebsite: null }} title="À savoir" />
            </div>
          </div>

          {mode === "contacts" && (
            <div className="flex flex-col gap-4 border-t border-black/5 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Counter label="Mobiles 06/07" n={mobiles} target={TRI_MOBILES} />
                <Counter label="Emails" n={emails} target={TRI_EMAILS} />
              </div>
              {(current.relevance === "VERY" || current.relevance === "EXTREMELY") &&
                !current.contacts.some((c) => (!c.stopped.includes("CALL") && c.phones.length) || (!c.stopped.includes("LINKEDIN") && c.linkedin)) &&
                !current.contacts.some((c) => !c.stopped.includes("EMAIL") && personalMail({ name: c.name, email: c.emails[0] ?? null, email2: c.emails[1] ?? null }, current.name)) && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="tri-a-unreachable">
                    Fiche A : les mails ne partent qu&apos;à une personne nommée (jamais à contact@…). Ajoute le mail d&apos;un décideur, un numéro ou un LinkedIn, sinon elle ne pourra
                    pas être prospectée.
                  </p>
                )}

              {current.contacts.length > 0 ? (
                <ul className="flex flex-col divide-y divide-black/5 rounded-xl border border-black/10">
                  {current.contacts.map((c) => (
                    <li key={c.id} className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                      <p className="font-semibold text-slate-900">
                        {c.name}
                        {c.role && <span className="font-normal text-slate-500"> · {c.role}</span>}
                        {c.isDecisionMaker && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Décideur</span>}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base font-semibold text-slate-900">
                        {c.phones.map((p) => (
                          <span key={p} className="inline-flex items-center gap-1.5 tabular-nums">
                            <PhoneIcon className="h-4 w-4 text-slate-500" />
                            {formatPhone(p)}
                          </span>
                        ))}
                        {c.emails.map((m) => (
                          <span key={m} className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
                            <MailIcon className="h-4 w-4 shrink-0 text-slate-500" />
                            {m}
                          </span>
                        ))}
                        {c.linkedin && (
                          <a href={cleanHref(c.linkedin)} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline">
                            in LinkedIn ↗
                          </a>
                        )}
                        {c.phones.length < 2 && (
                          <QuickField
                            label="numéro"
                            placeholder="06 12 34 56 78"
                            onSave={async (v) => {
                              const { warning, ...updated } = await triSaveContactDetail(c.id, "phone", v);
                              patchCurrent(current.id, (list) => list.map((x) => (x.id === c.id ? updated : x)));
                              return warning;
                            }}
                          />
                        )}
                        {c.emails.length < 2 && (
                          <QuickField
                            label="email"
                            placeholder="prenom@entreprise.fr"
                            onSave={async (v) => {
                              const { warning, ...updated } = await triSaveContactDetail(c.id, "email", v);
                              patchCurrent(current.id, (list) => list.map((x) => (x.id === c.id ? updated : x)));
                              return warning;
                            }}
                          />
                        )}
                        {!c.linkedin && (
                          <QuickField
                            label="LinkedIn"
                            placeholder="Lien du profil"
                            onSave={async (v) => {
                              const { warning, ...updated } = await triSaveContactDetail(c.id, "linkedin", v);
                              patchCurrent(current.id, (list) => list.map((x) => (x.id === c.id ? updated : x)));
                              return warning;
                            }}
                          />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">Aucun contact enregistré pour cette entreprise.</p>
              )}

              <form
                ref={formRef}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const fd = new FormData(form);
                  setAddError(null);
                  startAdding(async () => {
                    try {
                      const created = await triAddContact(current.id, fd);
                      patchCurrent(current.id, (list) => [...list, created]);
                      form.reset();
                    } catch (err) {
                      setAddError(errorText(err, "Ajout impossible"));
                    }
                  });
                }}
                className="grid grid-cols-1 gap-2 rounded-xl border-2 border-blue-200 bg-blue-50 p-4 sm:grid-cols-2"
              >
                <p className="font-semibold text-slate-900 sm:col-span-2">Ajouter un contact</p>
                <input name="name" placeholder="Nom" className={field} />
                <input name="role" placeholder="Fonction" className={field} />
                <input name="phone" placeholder="Téléphone" inputMode="tel" className={field} />
                <input name="email" placeholder="Email" inputMode="email" className={field} />
                <input name="linkedin" placeholder="Profil LinkedIn (https://…)" className={`${field} sm:col-span-2`} />
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" name="isDecisionMaker" /> Décideur
                </label>
                {addError && <p className="text-sm font-medium text-red-600 sm:col-span-2">{addError}</p>}
                <button disabled={adding} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60 sm:col-span-2">
                  {adding ? "Ajout…" : "Ajouter le contact"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {showCompetitors && (
        <CompetitorDialog
          key={current.id}
          companyId={current.id}
          companyName={current.name}
          current={current.competitors}
          options={competitorOptions}
          onClose={() => setShowCompetitors(false)}
          onSaved={(names) => {
            patchItem(current.id, (c) => ({ ...c, competitors: names }));
            setShowCompetitors(false);
          }}
        />
      )}
      {error && (
        <p className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
          {confirmDelete === current.id && (
            <button type="button" onClick={() => removeCompany(true)} className="rounded-md bg-red-600 px-3 py-1 text-xs font-bold text-white hover:bg-red-700">
              Supprimer quand même
            </button>
          )}
        </p>
      )}

      {mode === "relevance" ? (
        <>
          {current.suggestion && <SuggestionBanner s={current.suggestion} />}
        <div className="sticky bottom-[var(--rail-space)] z-20 grid grid-cols-4 gap-1.5 sm:gap-2 md:static">
          {RELEVANCE_ACTIONS.map((a) => (
            <button key={a.relevance} type="button" onClick={() => decide(a.relevance)} className={`flex flex-col items-center gap-0.5 rounded-xl border px-0.5 py-2.5 text-[11px] font-bold shadow-sm transition-colors sm:px-3 sm:py-3 sm:text-base ${a.relevance === suggested ? `${a.solid} ring-4 ring-orange-400/40` : a.tint}`}>
              <span className="text-lg leading-none">{a.arrow}</span>
              <span>{companyRelevanceLabels[a.relevance]}</span>
            </button>
          ))}
        </div>
        </>
      ) : mode === "tier" ? (
        <div className="sticky bottom-[var(--rail-space)] z-20 grid grid-cols-3 gap-1.5 sm:gap-2 md:static" data-testid="tri-tier-actions">
          {TIERS.map((t) => (
            <button key={t} type="button" onClick={() => chooseTier(t)} data-tier={t} className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-3 font-bold shadow-sm transition-opacity hover:opacity-90 ${TIER_COLORS[t]}`}>
              <span>{TIER_NAMES[t]}</span>
              <span className="text-[11px] font-medium opacity-80">{TIER_HINTS[t].replace(" de CA", "")}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="sticky bottom-[var(--rail-space)] z-20 grid grid-cols-2 gap-2 md:static">
          <button type="button" onClick={pass} title="Plus tard : la fiche reste dans « À contacter »" className="rounded-xl border border-black/15 bg-white px-4 py-3 font-semibold text-slate-700 hover:bg-slate-50">
            ← Passer
          </button>
          <button
            type="button"
            onClick={finish}
            data-testid="tri-done"
            title="La fiche part en prospection avec ses contacts actuels et sort de « À contacter »"
            className="rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-700"
          >
            Terminé →
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-sm text-slate-500">
        <button type="button" onClick={undo} disabled={history.length === 0} className="shrink-0 whitespace-nowrap rounded-md border border-black/15 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">
          ↶ Annuler
        </button>
        {mode !== "contacts" && (
          <button type="button" onClick={pass} className="shrink-0 whitespace-nowrap rounded-md border border-black/15 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
            Passer
          </button>
        )}
        {mode !== "tier" && <span className="hidden text-xs sm:inline">{mode === "relevance" ? "Glisse la carte (souris ou doigt)" : "Glisse la carte vers la droite quand c'est bon, vers la gauche pour passer"}</span>}
      </div>
    </div>
  );
}
