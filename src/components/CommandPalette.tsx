"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { Search } from "lucide-react";
import { companyRelevanceColors, companyRelevanceLabels, type StatusKey } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";
import type { SearchCompany, SearchContact } from "@/app/api/search/route";
import { errorText } from "@/lib/format";

type ActionKey = "open" | "call" | "mail" | "linkedin";
type Action = { key: ActionKey; label: string; run: () => void };
type Group = "Récents" | "Entreprises" | "Contacts" | "Pages et actions";
type Row =
  | { id: string; group: Group; kind: "command"; title: string; hint?: string; run: () => void }
  | { id: string; group: Group; kind: "company" | "contact"; title: string; sub: string; status?: StatusKey; relevance?: CompanyRelevance | null; actions: Action[] };

/** Dernières fiches ouvertes (sur cet appareil) : proposées dès l'ouverture de la recherche. */
const RECENT_KEY = "crm.recentCompanies";
type Recent = { id: string; name: string };
const readRecent = (): Recent[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.name === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
};
/** Note une fiche ouverte (fiche entreprise, ou choisie dans la recherche). */
export function rememberRecentCompany(id: string, name: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id, name }, ...readRecent().filter((r) => r.id !== id)].slice(0, 6)));
  } catch {}
}

const OPEN_EVENT = "cmdk:open";

/** Verbes reconnus en début de saisie : « appeler maison lumière », « mail rando », « linkedin od run »… */
const VERBS: { re: RegExp; key: ActionKey }[] = [
  { re: /^(appeler|appel|call|tel|tél)\s+/i, key: "call" },
  { re: /^(mail|mailer|email|ecrire|écrire|brouillon)\s+/i, key: "mail" },
  { re: /^(linkedin|li)\s+/i, key: "linkedin" },
  { re: /^(fiche|ouvrir|voir)\s+/i, key: "open" },
];
const parse = (q: string): { verb: ActionKey | null; term: string } => {
  for (const v of VERBS) if (v.re.test(q)) return { verb: v.key, term: q.replace(v.re, "").trim() };
  return { verb: null, term: q.trim() };
};
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const linkedinSearch = (name: string) => `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(name)}`;

/** Sur une fiche entreprise : elle rejoint les récents de la recherche. */
export function RememberRecentCompany({ id, name }: { id: string; name: string }) {
  useEffect(() => rememberRecentCompany(id, name), [id, name]);
  return null;
}

/** Barre de recherche de la barre du haut : un grand champ (ouvre la recherche, comme ⌘K). */
export function PaletteButton() {
  return (
    <button
      type="button"
      title="Rechercher une entreprise, un contact, un numéro ou une page"
      aria-label="Rechercher"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      className="flex h-9 items-center gap-2.5 rounded-lg bg-slate-100 px-3 text-sm text-slate-500 ring-1 ring-inset ring-black/5 transition-colors hover:bg-slate-200/70 hover:text-slate-900 sm:w-72 lg:w-96 xl:w-[28rem]"
      data-testid="search-bar"
    >
      <Search aria-hidden className="h-4 w-4 shrink-0" />
      <span className="hidden flex-1 truncate text-left sm:inline">Rechercher une entreprise, un contact, un numéro…</span>
      <kbd className="hidden shrink-0 rounded-md bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-slate-500 ring-1 ring-inset ring-black/10 sm:inline">⌘K</kbd>
    </button>
  );
}

/** Palette de commandes (⌘K / Ctrl+K) : retrouve une entreprise ou un contact, puis appelle, écrit ou ouvre LinkedIn en un geste. */
export function CommandPalette({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<{ term: string; companies: SearchCompany[]; contacts: SearchContact[] } | null>(null);
  const [sel, setSel] = useState(0);
  const [act, setAct] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);

  const { verb, term } = parse(query);
  const searching = term.length >= 2;

  function show() {
    setQuery("");
    setData(null);
    setSel(0);
    setAct(0);
    setStatus(null);
    setOpen(true);
  }
  function close() {
    setOpen(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) setOpen(false);
        else show();
      }
    };
    const onOpen = () => show();
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  });

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Recherche au fil de la frappe.
  useEffect(() => {
    if (!open || !searching) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((r: { companies: SearchCompany[]; contacts: SearchContact[] } | null) => {
          if (r) setData({ term, companies: r.companies, contacts: r.contacts });
        })
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, searching, term]);

  const go = (href: string, recent?: Recent) => {
    if (recent) rememberRecentCompany(recent.id, recent.name);
    close();
    router.push(href);
  };

  function draftMail(companyId: string, contactId?: string) {
    // Fenêtre ouverte tout de suite (touche Entrée = geste de l'utilisateur), pour ne pas être bloquée pendant la création du brouillon.
    const popup = window.open("about:blank", "_blank");
    setStatus("Création du brouillon Gmail…");
    fetch("/api/mail/draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ companyId, contactId: contactId ?? null }),
    })
      .then((res) => res.json() as Promise<{ ok: boolean; error?: string; url?: string; mode?: string; missing?: string[]; warning?: string }>)
      .then((r) => {
        if (!r.ok || !r.url) throw new Error(r.error ?? "Brouillon impossible");
        if (popup) popup.location.href = r.url;
        else window.open(r.url, "_blank");
        setStatus(
          `${r.mode === "draft" ? "Brouillon Gmail créé" : "Mail ouvert dans Gmail"}${r.missing?.length ? ` — à compléter : ${r.missing.join(", ")}` : ""}`
        );
        setTimeout(close, 1600);
      })
      .catch((e) => {
        popup?.close();
        setStatus(errorText(e, "Brouillon impossible"));
      });
  }

  function syncGmail() {
    setStatus("Lecture de Gmail…");
    fetch("/api/mail/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ force: true }) })
      .then((r) => r.json() as Promise<{ status: string; message?: string; changed: boolean; details: string[] }>)
      .then((r) => {
        if (r.status === "off") setStatus("Gmail n'est pas connecté (page Agenda).");
        else if (r.status === "reconnect" || r.status === "error") setStatus(r.message ?? "Gmail indisponible");
        else {
          setStatus(r.changed ? r.details.join(" · ") : "Rien de nouveau dans Gmail.");
          if (r.changed) router.refresh();
        }
      })
      .catch(() => setStatus("Gmail indisponible"));
  }

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const commands: { title: string; keywords: string; href?: string; run?: () => void }[] = [
      { title: "Prospecter — Appels", keywords: "cockpit cold call", href: "/prospecter?canal=CALL" },
      { title: "Prospecter — Mails", keywords: "cockpit email relances", href: "/prospecter?canal=EMAIL" },
      { title: "Prospecter — LinkedIn", keywords: "cockpit messages", href: "/prospecter?canal=LINKEDIN" },
      { title: "Clients — démo et étapes d'après", keywords: "suivi clients demo essai test attente pilote deploye deploiement", href: "/suivre" },
      { title: "Clients — tous par étape", keywords: "suivi clients vue ensemble", href: "/suivre?vue=etapes" },
      { title: "Pilotage › Charge — départs, mails et appels à faire par jour", keywords: "charge plan de charge départs mails appels jour semaine prévision volume", href: "/charge" },
      { title: "Pilotage › Qualité des fiches — à trier, à contacter, statuts", keywords: "tableau de bord tri statistiques chiffres statuts pertinence plateforme suivi fiches", href: "/tableau-de-bord" },
      { title: "Tri — pertinence et contacts", keywords: "trier swipe pertinence contacts concurrent", href: "/tri" },
      { title: "Listes — À prospecter", keywords: "listes à prospecter secteurs tâches du jour niveau a b c", href: "/listes" },
      { title: "Pilotage › Activité — semaine, objectifs, taux, objections", keywords: "semaine prospection suivi hebdo hebdomadaire objectifs taux conversion demos refus", href: "/semaine" },
      { title: "Pilotage › Marché — prospection par secteur, graphiques", keywords: "marche secteurs couverture graphiques statistiques analyse entonnoir creneaux appels refus tier plateforme commercial", href: "/marche" },
      { title: "Pilotage › Cycle de vente", keywords: "cycle cold call mail etapes tableau", href: "/cycle" },
      ...(isAdmin ? [{ title: "P&L", keywords: "pnl chiffre affaires simulation clients", href: "/pnl" }] : []),
      { title: "Ma journée", keywords: "aujourd'hui tâches du jour agenda", href: "/" },
      { title: "Ma journée — maintenant", keywords: "accueil suivi quoi faire maintenant", href: isAdmin ? "/" : "/mon-suivi" },
      { title: "Listes — Pipeline", keywords: "pipeline colonnes kanban etapes", href: "/companies?view=pipeline" },
      { title: "Listes — Entreprises", keywords: "entreprises liste fiches tableau", href: "/companies" },
      { title: "Nouvelle entreprise", keywords: "créer ajouter", href: "/companies/new" },
      { title: "Agenda", keywords: "calendrier démos", href: "/calendar" },
      { title: "Agenda — ma journée heure par heure", keywords: "calendrier jour planning créneaux", href: "/calendar?view=day&who=me" },
      { title: "Messages", keywords: "messagerie discuter équipe collègue chat", href: "/messages" },
      { title: "Historique de toute l'équipe", keywords: "historique activité journal qui a fait quoi modifications suppressions", href: "/historique" },
      { title: "Historique — aujourd'hui", keywords: "historique activité du jour équipe", href: "/historique?period=today" },
      { title: "Admin & Compta", keywords: "admin compta finance p&l documents", href: isAdmin ? "/gestion#admin" : "/admin" },
      ...(isAdmin ? [{ title: "Gestion", keywords: "objectifs modèles variables utilisateurs", href: "/gestion" }] : []),
      { title: "Vérifier Gmail maintenant", keywords: "réponses mails envoyés boîte", run: syncGmail },
    ];
    // Rien de tapé : les dernières fiches ouvertes d'abord.
    if (!term && !verb) {
      for (const r of readRecent()) {
        out.push({ id: `recent:${r.id}`, group: "Récents", kind: "company", title: r.name, sub: "", actions: [{ key: "open", label: "Fiche", run: () => go(`/companies/${r.id}`, r) }] });
      }
    }
    if (data && data.term === term) {
      for (const c of data.companies) {
        const actions: Action[] = [{ key: "open", label: "Fiche", run: () => go(`/companies/${c.id}`, c) }];
        if (c.phone) actions.push({ key: "call", label: `Appeler ${c.phone}`, run: () => { close(); window.location.assign(`tel:${c.phone!.replace(/\s/g, "")}`); } });
        if (c.email) actions.push({ key: "mail", label: "Mail", run: () => draftMail(c.id) });
        actions.push({ key: "linkedin", label: "LinkedIn", run: () => { close(); window.open(c.linkedin ?? linkedinSearch(c.name), "_blank", "noopener,noreferrer"); } });
        out.push({ id: `co:${c.id}`, group: "Entreprises", kind: "company", title: c.name, sub: [c.city, c.sector].filter(Boolean).join(" · "), status: c.status as StatusKey, relevance: c.relevance, actions });
      }
      for (const k of data.contacts) {
        const actions: Action[] = [{ key: "open", label: "Fiche", run: () => go(`/companies/${k.companyId}`, { id: k.companyId, name: k.companyName }) }];
        if (k.phone) actions.push({ key: "call", label: `Appeler ${k.phone}`, run: () => { close(); window.location.assign(`tel:${k.phone!.replace(/\s/g, "")}`); } });
        if (k.email) actions.push({ key: "mail", label: "Mail", run: () => draftMail(k.companyId, k.id) });
        actions.push({ key: "linkedin", label: "LinkedIn", run: () => { close(); window.open(k.linkedin ?? linkedinSearch(`${k.name} ${k.companyName}`), "_blank", "noopener,noreferrer"); } });
        out.push({ id: `ct:${k.id}`, group: "Contacts", kind: "contact", title: k.name, sub: [k.role, k.companyName].filter(Boolean).join(" · "), actions });
      }
    }
    // Pages et actions du CRM, après les fiches.
    if (!verb) {
      const t = plain(term);
      for (const c of commands) {
        if (t && !plain(`${c.title} ${c.keywords}`).includes(t)) continue;
        out.push({ id: `cmd:${c.title}`, group: "Pages et actions", kind: "command", title: c.title, run: c.run ?? (() => go(c.href!)) });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, term, verb, isAdmin]);

  // Action mise en avant d'une ligne : celle du verbe tapé (« appeler … »), sinon la fiche.
  const defaultAct = (row: Row | undefined) => {
    if (!row || row.kind === "command") return 0;
    const i = verb ? row.actions.findIndex((a) => a.key === verb) : 0;
    return i === -1 ? 0 : i;
  };
  const current = rows[Math.min(sel, rows.length - 1)];
  const activeAct = current && current.kind !== "command" ? Math.min(act >= 0 ? act : defaultAct(current), current.actions.length - 1) : 0;

  useEffect(() => {
    rowRefs.current[Math.min(sel, rows.length - 1)]?.scrollIntoView({ block: "nearest" });
  }, [sel, rows.length]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!rows.length) return;
      const next = (Math.min(sel, rows.length - 1) + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length;
      setSel(next);
      setAct(-1);
    } else if (e.key === "Tab" && current && current.kind !== "command") {
      e.preventDefault();
      const n = current.actions.length;
      setAct((activeAct + (e.shiftKey ? n - 1 : 1)) % n);
    } else if (e.key === "Enter" && current) {
      e.preventDefault();
      if (current.kind === "command") current.run();
      else current.actions[activeAct]?.run();
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-start justify-center pt-[12dvh] px-4" onMouseDown={close} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche et actions rapides"
        className="w-full max-w-2xl rounded-xl bg-white text-slate-900 shadow-2xl border border-black/10 overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-black/10 px-4">
        <Search aria-hidden className="h-5 w-5 shrink-0 text-slate-400" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSel(0);
            setAct(-1);
            setStatus(null);
          }}
          onKeyDown={onKeyDown}
          placeholder="Entreprise, contact, numéro, ville, page… (essaie « appeler maison », « mail rando »)"
          className="w-full py-4 text-lg outline-none"
          aria-label="Rechercher"
        />
        </div>
        <ul className="max-h-[60dvh] overflow-y-auto py-1">
          {rows.map((row, i) => {
            const selected = i === Math.min(sel, rows.length - 1);
            const header = i === 0 || rows[i - 1].group !== row.group;
            return (
              <Fragment key={row.id}>
              {header && <li className="px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wide text-slate-400">{row.group}</li>}
              <li
                ref={(el) => {
                  rowRefs.current[i] = el;
                }}
                onMouseMove={() => {
                  if (!selected) {
                    setSel(i);
                    setAct(-1);
                  }
                }}
                className={`px-4 py-2 flex items-center justify-between gap-3 ${selected ? "bg-violet-50" : ""}`}
              >
                {row.kind === "command" ? (
                  <button type="button" onClick={row.run} className="w-full text-left text-sm font-medium py-1">
                    {row.title}
                  </button>
                ) : (
                  <>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-semibold">
                        <span className="truncate">{row.title}</span>
                        {row.relevance && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${companyRelevanceColors[row.relevance].bg} ${companyRelevanceColors[row.relevance].text}`}>
                            {companyRelevanceLabels[row.relevance]}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 truncate flex items-center gap-1.5">
                        {row.status && (
                          <StatusPill k={row.status} tiny className="shrink-0" />
                        )}
                        <span className="truncate">{row.sub}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {row.actions.map((a, ai) => (
                        <button
                          key={a.key}
                          type="button"
                          onClick={a.run}
                          className={`rounded-md border px-2 py-1 text-xs font-medium hover:bg-slate-100 ${
                            selected && ai === activeAct ? "border-violet-500 ring-2 ring-violet-300 bg-white" : "border-black/15 bg-white"
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </li>
              </Fragment>
            );
          })}
          {searching && (!data || data.term !== term) && <li className="px-4 py-3 text-sm text-slate-500">Recherche…</li>}
          {searching && data?.term === term && rows.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Aucun résultat pour « {term} ».</li>}
        </ul>
        {status && <p className="border-t border-black/10 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700">{status}</p>}
      </div>
    </div>
  );
}
