"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";
import { Search } from "lucide-react";
import type { StatusKey } from "@/lib/labels";
import type { SearchCompany, SearchContact } from "@/app/api/search/route";

type ActionKey = "open" | "call" | "mail" | "linkedin";
type Action = { key: ActionKey; label: string; run: () => void };
type Row =
  | { id: string; kind: "command"; title: string; hint?: string; run: () => void }
  | { id: string; kind: "company" | "contact"; title: string; sub: string; status?: StatusKey; actions: Action[] };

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

/** Bouton loupe de la barre de navigation (ouvre la palette, comme ⌘K). */
export function PaletteButton() {
  return (
    <button
      type="button"
      title="Rechercher une entreprise ou un contact (⌘K)"
      aria-label="Rechercher"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      className="flex h-9 items-center gap-2 rounded-lg bg-white/10 px-3 text-sm text-blue-100/80 transition-colors hover:bg-white/15 hover:text-white"
    >
      <Search aria-hidden className="h-4 w-4" />
      <span className="hidden lg:inline 2xl:hidden">Rechercher</span>
      <kbd className="hidden rounded border border-white/20 px-1.5 text-xs font-medium lg:inline 2xl:hidden">⌘K</kbd>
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

  const go = (href: string) => {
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
        setStatus(e instanceof Error ? e.message : "Brouillon impossible");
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
      { title: "Clients — tous par étape", keywords: "suivi clients vue ensemble", href: "/suivre?vue=tous" },
      { title: "Tableau de bord — fiches à trier, à contacter, statuts", keywords: "tableau de bord statistiques chiffres statuts pertinence plateforme suivi fiches", href: "/tableau-de-bord" },
      { title: "Tri — pertinence et contacts", keywords: "trier swipe pertinence contacts concurrent", href: "/tri" },
      { title: "Listes à prospecter", keywords: "listes secteurs tâches du jour niveau a b c", href: "/listes" },
      { title: "Pilotage — semaine, objectifs, taux, objections", keywords: "suivi hebdo hebdomadaire objectifs taux conversion demos refus", href: "/semaine" },
      { title: "Cycle de vente — tableau par étape", keywords: "cycle cold call mail etapes", href: "/cycle" },
      ...(isAdmin ? [{ title: "P&L", keywords: "pnl chiffre affaires simulation clients", href: "/pnl" }] : []),
      { title: "Ma journée — toutes les tâches du jour", keywords: "aujourd'hui tâches du jour agenda", href: "/today" },
      { title: "Ma journée — maintenant", keywords: "accueil suivi quoi faire maintenant", href: isAdmin ? "/" : "/mon-suivi" },
      { title: "Entreprises", keywords: "liste pipeline", href: "/companies" },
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
    if (!verb) {
      const t = plain(term);
      for (const c of commands) {
        if (t && !plain(`${c.title} ${c.keywords}`).includes(t)) continue;
        out.push({ id: `cmd:${c.title}`, kind: "command", title: c.title, run: c.run ?? (() => go(c.href!)) });
      }
    }
    if (data && data.term === term) {
      for (const c of data.companies) {
        const actions: Action[] = [{ key: "open", label: "Fiche", run: () => go(`/companies/${c.id}`) }];
        if (c.phone) actions.push({ key: "call", label: `Appeler ${c.phone}`, run: () => { close(); window.location.assign(`tel:${c.phone!.replace(/\s/g, "")}`); } });
        if (c.email) actions.push({ key: "mail", label: "Mail", run: () => draftMail(c.id) });
        actions.push({ key: "linkedin", label: "LinkedIn", run: () => { close(); window.open(c.linkedin ?? linkedinSearch(c.name), "_blank", "noopener,noreferrer"); } });
        out.push({ id: `co:${c.id}`, kind: "company", title: c.name, sub: [c.city, c.sector].filter(Boolean).join(" · "), status: c.status as StatusKey, actions });
      }
      for (const k of data.contacts) {
        const actions: Action[] = [{ key: "open", label: "Fiche", run: () => go(`/companies/${k.companyId}`) }];
        if (k.phone) actions.push({ key: "call", label: `Appeler ${k.phone}`, run: () => { close(); window.location.assign(`tel:${k.phone!.replace(/\s/g, "")}`); } });
        if (k.email) actions.push({ key: "mail", label: "Mail", run: () => draftMail(k.companyId, k.id) });
        actions.push({ key: "linkedin", label: "LinkedIn", run: () => { close(); window.open(k.linkedin ?? linkedinSearch(`${k.name} ${k.companyName}`), "_blank", "noopener,noreferrer"); } });
        out.push({ id: `ct:${k.id}`, kind: "contact", title: k.name, sub: [k.role, k.companyName].filter(Boolean).join(" · "), actions });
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
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-start justify-center pt-[12vh] px-4" onMouseDown={close} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche et actions rapides"
        className="w-full max-w-xl rounded-xl bg-white text-slate-900 shadow-2xl border border-black/10 overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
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
          placeholder="Entreprise ou contact… (essaie « appeler maison », « mail rando », « linkedin od run »)"
          className="w-full px-4 py-3.5 text-base outline-none border-b border-black/10"
          aria-label="Rechercher"
        />
        <ul className="max-h-[50vh] overflow-y-auto py-1">
          {rows.map((row, i) => {
            const selected = i === Math.min(sel, rows.length - 1);
            return (
              <li
                key={row.id}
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
                      <p className="font-semibold truncate">{row.title}</p>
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
            );
          })}
          {searching && (!data || data.term !== term) && <li className="px-4 py-3 text-sm text-slate-500">Recherche…</li>}
          {searching && data?.term === term && rows.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Aucun résultat pour « {term} ».</li>}
        </ul>
        <div className="border-t border-black/10 bg-slate-50 px-4 py-2 text-xs text-slate-500 flex items-center justify-between gap-3 flex-wrap">
          <span>↑↓ choisir · Tab changer d&apos;action · ↵ lancer · Échap fermer</span>
          {status && <span className="font-medium text-slate-700">{status}</span>}
        </div>
      </div>
    </div>
  );
}
