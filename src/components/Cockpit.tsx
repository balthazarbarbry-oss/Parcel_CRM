"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import {
  createContact,
  fillProspectQueue,
  logExpressAction,
  postponeEntryToTomorrow,
  recordProspectOutcome,
  undoProspectAction,
  updateContact,
} from "@/app/actions";
import { CHANNEL_LABELS, OUTCOMES, type ActionResult, type Channel, type ExpressKind, type OutcomeDef, type UndoToken } from "@/lib/outcomes";
import { fillTemplate, fillTemplateNodes } from "@/lib/templateVars";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import {
  companyCmsColors,
  companyCmsLabels,
  companyRelevanceColors,
  companyRelevanceLabels,
  interactionTypeLabels,
  pipelineStatusLabels,
  pipelineStatusSolid,
} from "@/lib/labels";
import type { CalendarEntryType, CompanyCms, CompanyRelevance, InteractionType, PipelineStatus } from "@/generated/prisma";

export type CockpitItem = {
  id: string;
  type: CalendarEntryType;
  followUpNumber: number;
  overdue: boolean;
  date: string;
  notes: string | null;
  company: {
    id: string;
    name: string;
    legalName: string | null;
    website: string | null;
    sector: string | null;
    city: string | null;
    size: string | null;
    score: number | null;
    siren: string | null;
    revenue: number | null;
    productCount: number | null;
    avgPrice: number | null;
    monthlyVisits: number | null;
    linkedin: string | null;
    instagram: string | null;
    status: PipelineStatus;
    relevance: CompanyRelevance | null;
    cms: CompanyCms | null;
    notes: string | null;
  };
  contact: { id: string; name: string; role: string | null; email: string | null; phone: string | null } | null;
  history: { id: string; date: string; type: InteractionType; content: string; authorName: string | null }[];
};

type Template = { id: string; name: string; subject: string; body: string };
type Toast = { ok: boolean; text: string; undo?: boolean; meetLink?: string | null };
type LastAction = { token: UndoToken; restoreId?: string; companyName: string };

const TONE: Record<OutcomeDef["tone"], string> = {
  positive: "border-emerald-300 text-emerald-900 hover:bg-emerald-50",
  neutral: "border-slate-300 text-slate-900 hover:bg-slate-50",
  warning: "border-amber-300 text-slate-900 hover:bg-amber-50",
  negative: "border-red-300 text-red-800 hover:bg-red-50",
};

const pill = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold";
const expressBtn = "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors";
const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";

const cleanUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const shortRevenue = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€` : n >= 1e3 ? `${Math.round(n / 1e3)} k€` : euros(n);

function defaultTemplateId(templates: Template[], followUp: number) {
  const pattern = followUp > 0 ? /relance/i : /premier|contact/i;
  return templates.find((t) => pattern.test(t.name))?.id ?? templates[0]?.id ?? "";
}

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

function copyText(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

/** Numéro au format international sans « + » (33612345678), pour WhatsApp. */
function intlNumber(phone: string): string | null {
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `33${d.slice(1)}`;
  return d.length >= 10 ? d : null;
}
const isMobile = (phone: string | null | undefined) => !!phone && /^33[67]/.test(intlNumber(phone) ?? "");

const AUTODIAL_KEY = "cockpit.autodial";
function subscribeAutoDial(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(AUTODIAL_KEY, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(AUTODIAL_KEY, cb);
  };
}
function readAutoDial() {
  try {
    return localStorage.getItem(AUTODIAL_KEY) === "1";
  } catch {
    return false;
  }
}
function writeAutoDial(v: boolean) {
  try {
    localStorage.setItem(AUTODIAL_KEY, v ? "1" : "0");
  } catch {}
  window.dispatchEvent(new Event(AUTODIAL_KEY));
}

export function Cockpit({
  channel,
  who,
  canSeeAll,
  counts,
  items,
  templates,
  googleReady,
  meName,
  gmailAccountEmail,
}: {
  channel: Channel;
  who: "me" | "all";
  canSeeAll: boolean;
  counts: Record<Channel, number>;
  items: CockpitItem[];
  templates: Record<Channel, Template[]>;
  googleReady: boolean;
  meName: string;
  gmailAccountEmail: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [processed, setProcessed] = useState(0);
  const [active, setActive] = useState<OutcomeDef | null>(null);
  const [note, setNote] = useState("");
  const [templateChoice, setTemplateChoice] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [expressPending, setExpressPending] = useState<{ kind: ExpressKind; label: string } | null>(null);
  const [editingContact, setEditingContact] = useState(false);
  const [fillCount, setFillCount] = useState(channel === "CALL" ? 15 : 20);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const autoDial = useSyncExternalStore(subscribeAutoDial, readAutoDial, () => false);
  const formRef = useRef<HTMLFormElement>(null);
  const dialArmed = useRef(false);

  const outcomes = OUTCOMES[channel];
  const demoDef = outcomes.find((o) => o.input === "demo")!;

  const queue = useMemo(() => {
    const open = items.filter((i) => !doneIds.has(i.id));
    const rank = (id: string) => skipped.indexOf(id);
    return [...open].sort((a, b) => rank(a.id) - rank(b.id));
  }, [items, doneIds, skipped]);
  const current = queue[0] ?? null;

  const vars = {
    prenom: current?.contact?.name.split(" ")[0] ?? "",
    nom: current?.contact?.name ?? "",
    entreprise: current?.company.name ?? "",
  };
  const channelTemplates = templates[channel];
  const templateId = templateChoice ?? (current ? defaultTemplateId(channelTemplates, current.followUpNumber) : "");
  const template = channelTemplates.find((t) => t.id === templateId);

  const pickTemplate = (c: Channel) =>
    c === channel ? template : templates[c].find((t) => t.id === defaultTemplateId(templates[c], 0));
  const mailTemplate = pickTemplate("EMAIL");
  const mailSubject = mailTemplate ? fillTemplate(mailTemplate.subject, vars) : "";
  const mailBody = mailTemplate ? fillTemplate(mailTemplate.body, vars) : "";
  const linkedinTemplate = pickTemplate("LINKEDIN");
  const linkedinBody = linkedinTemplate ? fillTemplate(linkedinTemplate.body, vars) : "";
  const shortMessage = current
    ? `Bonjour ${vars.prenom || ""}, ${meName} de Parcel. J'ai essayé de vous joindre au sujet de ${current.company.name} : quand seriez-vous disponible pour un court échange ?`.replace("Bonjour ,", "Bonjour,")
    : "";

  const phone = current?.contact?.phone ?? null;
  const email = current?.contact?.email ?? null;
  const linkedinSearch = current
    ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${current.contact?.name ?? ""} ${current.company.name}`.trim())}`
    : "";
  const hrefs = {
    call: phone ? `tel:${phone.replace(/\s/g, "")}` : null,
    mail: email ? gmailComposeUrl({ to: email, subject: mailSubject, body: mailBody, authuser: gmailAccountEmail }) : null,
    linkedin: current ? (current.company.linkedin ?? linkedinSearch) : null,
    whatsapp: phone && isMobile(phone) ? `https://wa.me/${intlNumber(phone)}?text=${encodeURIComponent(shortMessage)}` : null,
    sms: phone && isMobile(phone) ? `sms:${phone.replace(/\s/g, "")}?&body=${encodeURIComponent(shortMessage)}` : null,
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 12000 : toast.ok ? 5000 : 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!dialArmed.current) return;
    dialArmed.current = false;
    if (autoDial && channel === "CALL" && hrefs.call) window.location.assign(hrefs.call);
    // Ne se déclenche qu'au changement de prospect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  function resetForNext() {
    setActive(null);
    setNote("");
    setTemplateChoice(null);
    setExpressPending(null);
    setEditingContact(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showResult(r: ActionResult, companyName: string, restoreId?: string) {
    if (r.meetLink) copyText(r.meetLink);
    setLastAction({ token: r.undo, restoreId, companyName });
    setToast({ ok: true, text: `${companyName} — ${r.summary}`, undo: true, meetLink: r.meetLink });
  }

  function submit(def: OutcomeDef, form?: FormData) {
    if (!current) return;
    const { id, company } = current;
    const fd = form ?? new FormData();
    fd.set("note", note);
    setDoneIds((s) => new Set(s).add(id));
    dialArmed.current = true;
    resetForNext();
    startTransition(async () => {
      try {
        const r = await recordProspectOutcome(id, def.key, fd);
        setProcessed((n) => n + 1);
        showResult(r, company.name, id);
      } catch (e) {
        setDoneIds((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de l'enregistrement" });
      }
    });
  }

  function choose(def: OutcomeDef) {
    if (def.input) setActive(def);
    else submit(def);
  }

  /** Ouvre l'outil (Gmail, LinkedIn, WhatsApp, SMS) puis demande confirmation pour journaliser et planifier la relance. */
  function launch(kind: ExpressKind) {
    if (!current) return;
    if (kind === "EMAIL") {
      if (!hrefs.mail) {
        setEditingContact(true);
        setToast({ ok: false, text: "Ajoute l'email du contact pour lui écrire (touche E)" });
        return;
      }
      window.open(hrefs.mail, "_blank", "noopener,noreferrer");
      setExpressPending({ kind, label: "Mail ouvert dans Gmail" });
    } else if (kind === "LINKEDIN" && hrefs.linkedin) {
      if (linkedinBody) copyText(linkedinBody);
      window.open(hrefs.linkedin, "_blank", "noopener,noreferrer");
      setExpressPending({
        kind,
        label: `${current.company.linkedin ? "Profil LinkedIn ouvert" : "Recherche LinkedIn ouverte"}${linkedinBody ? ", message copié (colle-le avec ⌘V)" : ""}`,
      });
    } else if (kind === "WHATSAPP" && hrefs.whatsapp) {
      window.open(hrefs.whatsapp, "_blank", "noopener,noreferrer");
      setExpressPending({ kind, label: "WhatsApp ouvert avec un message pré-rempli" });
    } else if (kind === "SMS" && hrefs.sms) {
      window.location.assign(hrefs.sms);
      setExpressPending({ kind, label: "SMS pré-rempli ouvert" });
    }
  }

  function confirmExpress() {
    if (!expressPending || !current) return;
    const { kind } = expressPending;
    setExpressPending(null);
    const sameChannel = (kind === "EMAIL" && channel === "EMAIL") || (kind === "LINKEDIN" && channel === "LINKEDIN");
    if (sameChannel) {
      submit(outcomes.find((o) => o.key === "SENT")!);
      return;
    }
    runExpress(kind);
  }

  function runExpress(kind: ExpressKind, form?: FormData) {
    if (!current) return;
    const { id, company } = current;
    startTransition(async () => {
      try {
        const r = await logExpressAction(id, kind, form ?? new FormData());
        showResult(r, company.name);
      } catch (e) {
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec" });
      }
    });
  }

  function undoLast() {
    const t = lastAction;
    if (!t) return;
    const token = t.token;
    setLastAction(null);
    setToast({ ok: true, text: "Annulation en cours…" });
    startTransition(async () => {
      try {
        await undoProspectAction(token);
        if (t.restoreId) {
          const restoreId = t.restoreId;
          setDoneIds((s) => {
            const next = new Set(s);
            next.delete(restoreId);
            return next;
          });
          setProcessed((n) => Math.max(0, n - 1));
        }
        setToast({ ok: true, text: `${t.companyName} — action annulée, tout est revenu comme avant` });
        router.refresh();
      } catch (e) {
        setLastAction(t);
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de l'annulation" });
      }
    });
  }

  function skip() {
    if (!current || queue.length < 2) return;
    const id = current.id;
    setSkipped((s) => [...s.filter((x) => x !== id), id]);
    resetForNext();
  }

  function postpone() {
    if (!current) return;
    const { id, company } = current;
    setDoneIds((s) => new Set(s).add(id));
    dialArmed.current = true;
    resetForNext();
    startTransition(async () => {
      try {
        await postponeEntryToTomorrow(id);
        setToast({ ok: true, text: `${company.name} — reporté à demain` });
      } catch (e) {
        setDoneIds((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec du report" });
      }
    });
  }

  function saveContact(form: FormData) {
    if (!current) return;
    const { contact, company } = current;
    startTransition(async () => {
      try {
        if (contact) await updateContact(contact.id, form);
        else await createContact(company.id, form);
        setEditingContact(false);
        setToast({ ok: true, text: `${company.name} — contact mis à jour` });
        router.refresh();
      } catch (e) {
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de la mise à jour du contact" });
      }
    });
  }

  function flash(key: string, text: string) {
    copyText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if (active && e.key === "Enter") {
          e.preventDefault();
          formRef.current?.requestSubmit();
        }
        return;
      }
      if (e.key === "Escape") {
        setActive(null);
        setExpressPending(null);
        setEditingContact(false);
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      if (isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && lastAction) {
        e.preventDefault();
        undoLast();
        return;
      }
      if (!current) return;
      if (e.key === "Enter" && expressPending) {
        e.preventDefault();
        confirmExpress();
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= outcomes.length) {
        e.preventDefault();
        choose(outcomes[n - 1]);
        return;
      }
      const actions: Record<string, () => void> = {
        c: () => {
          if (hrefs.call) window.location.assign(hrefs.call);
        },
        m: () => launch("EMAIL"),
        l: () => launch("LINKEDIN"),
        w: () => launch("WHATSAPP"),
        g: () => setActive(demoDef),
        e: () => setEditingContact(true),
        s: skip,
        d: postpone,
        n: () => document.getElementById("cockpit-note")?.focus(),
      };
      if (actions[key]) {
        e.preventDefault();
        actions[key]();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const elapsed = Math.floor((now - startedAt) / 1000);
  const timer = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const tabHref = (c: Channel, w = who) => `/prospecter?canal=${c}${w === "all" ? "&who=all" : ""}`;
  const defaultDemoDate = format(new Date(now + 2 * 86400000), "yyyy-MM-dd");
  const defaultCallbackDate = format(new Date(now + 86400000), "yyyy-MM-dd");

  const channelFirst = channel === "EMAIL" ? "M" : channel === "LINKEDIN" ? "L" : "C";
  const express = (
    current
      ? [
          { key: "C", label: "Appeler", className: "bg-violet-600 text-white hover:bg-violet-700", show: !!hrefs.call, href: hrefs.call ?? undefined },
          { key: "M", label: "Mail", className: "bg-red-600 text-white hover:bg-red-700", show: true, onClick: () => launch("EMAIL") },
          { key: "L", label: "LinkedIn", className: "bg-blue-950 text-white hover:bg-blue-900", show: true, onClick: () => launch("LINKEDIN") },
          { key: "W", label: "WhatsApp", className: "bg-emerald-600 text-white hover:bg-emerald-700", show: !!hrefs.whatsapp, onClick: () => launch("WHATSAPP") },
          { key: "", label: "SMS", className: "border border-black/15 hover:bg-slate-50", show: !!hrefs.sms, onClick: () => launch("SMS") },
          { key: "G", label: "Démo + Meet", className: "bg-sky-600 text-white hover:bg-sky-700", show: true, onClick: () => setActive(demoDef) },
        ]
      : []
  )
    .filter((x) => x.show)
    .sort((a, b) => Number(b.key === channelFirst) - Number(a.key === channelFirst));

  return (
    <div className="mx-[calc(50%-50vw)] px-4 sm:px-6">
      <div className="max-w-[1400px] mx-auto flex flex-col gap-4">
        <header className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight">Prospecter</h1>
            <nav className="flex items-center gap-1 rounded-lg border border-black/10 bg-white p-1">
              {(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => (
                <Link
                  key={c}
                  href={tabHref(c)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    c === channel ? "bg-blue-950 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {CHANNEL_LABELS[c]} <span className={c === channel ? "text-blue-200" : "text-slate-400"}>{counts[c]}</span>
                </Link>
              ))}
            </nav>
            {canSeeAll && (
              <nav className="flex items-center gap-1 rounded-lg border border-black/10 bg-white p-1 text-sm">
                {(["me", "all"] as const).map((w) => (
                  <Link
                    key={w}
                    href={tabHref(channel, w)}
                    className={`rounded-md px-3 py-1.5 font-medium ${w === who ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    {w === "me" ? "Ma file" : "Toute l'équipe"}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-500">
            {channel === "CALL" && (
              <label className="flex items-center gap-1.5 cursor-pointer" title="Compose automatiquement le numéro du prospect suivant">
                <input type="checkbox" checked={autoDial} onChange={(e) => writeAutoDial(e.target.checked)} />
                Appel auto
              </label>
            )}
            <span>
              <strong className="text-slate-900">{queue.length}</strong> à traiter · <strong className="text-slate-900">{processed}</strong> traité(s)
            </span>
            {lastAction && (
              <button type="button" onClick={undoLast} className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50" title={`Annuler la dernière action (${lastAction.companyName})`}>
                ↶ Annuler <Kbd>Z</Kbd>
              </button>
            )}
            <span className="font-mono text-slate-700" title="Durée de la session">{timer}</span>
          </div>
        </header>

        {current && (
          <p className="hidden md:flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <Kbd>1</Kbd>–<Kbd>{outcomes.length}</Kbd> résultat <Kbd>C</Kbd> appeler <Kbd>M</Kbd> mail <Kbd>L</Kbd> LinkedIn
            {hrefs.whatsapp && (
              <>
                <Kbd>W</Kbd> WhatsApp
              </>
            )}
            <Kbd>G</Kbd> démo + Meet <Kbd>E</Kbd> contact <Kbd>N</Kbd> note <Kbd>S</Kbd> passer <Kbd>D</Kbd> demain <Kbd>Z</Kbd> annuler
          </p>
        )}

        {toast && (
          <div
            role="status"
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-max max-w-[min(92vw,760px)] shadow-lg rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-3 flex-wrap ${
              toast.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            <span>
              {toast.ok ? "✓ " : ""}
              {toast.text}
            </span>
            {toast.meetLink && (
              <a href={toast.meetLink} target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                Ouvrir le Meet
              </a>
            )}
            {toast.undo && lastAction && (
              <button type="button" onClick={undoLast} className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-semibold hover:bg-emerald-100">
                Annuler <Kbd>Z</Kbd>
              </button>
            )}
          </div>
        )}

        {!current ? (
          <section className="rounded-2xl border border-black/10 bg-white p-10 flex flex-col items-center gap-4 text-center">
            <h2 className="text-xl font-semibold">File {CHANNEL_LABELS[channel].toLowerCase()} terminée</h2>
            <p className="text-slate-500 max-w-md">
              {processed > 0 ? `${processed} action(s) traitée(s) en ${timer}. ` : ""}
              Plus rien à traiter aujourd&apos;hui sur ce canal. Remplis ta file avec tes meilleurs prospects (score le plus élevé) :
            </p>
            {canSeeAll && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={fillCount}
                  onChange={(e) => setFillCount(Number(e.target.value))}
                  className="w-20 rounded-md border border-black/15 px-3 py-2 text-sm"
                  aria-label="Nombre de prospects"
                />
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      try {
                        const r = await fillProspectQueue(channel, fillCount);
                        setToast({ ok: r.added > 0, text: r.added > 0 ? `${r.added} prospect(s) ajouté(s) à ta file` : "Aucun prospect disponible pour ce canal" });
                        router.refresh();
                      } catch (e) {
                        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec" });
                      }
                    })
                  }
                  className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900 disabled:opacity-60"
                >
                  Remplir ma file
                </button>
              </div>
            )}
            <div className="flex gap-3 text-sm">
              {(Object.keys(CHANNEL_LABELS) as Channel[])
                .filter((c) => c !== channel && counts[c] > 0)
                .map((c) => (
                  <Link key={c} href={tabHref(c)} className="text-blue-800 hover:underline">
                    Passer aux {CHANNEL_LABELS[c].toLowerCase()} ({counts[c]}) →
                  </Link>
                ))}
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4 items-start">
            <section className="rounded-2xl border border-black/10 bg-white p-5 sm:p-6 flex flex-col gap-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-2xl font-bold tracking-tight truncate">{current.company.name}</h2>
                    {current.overdue && <span className={`${pill} bg-red-100 text-red-700`}>En retard</span>}
                    {current.followUpNumber > 0 && <span className={`${pill} bg-blue-100 text-blue-800`}>Relance n°{current.followUpNumber}</span>}
                  </div>
                  {current.company.website && (
                    <a href={current.company.website} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline text-sm">
                      {cleanUrl(current.company.website)} ↗
                    </a>
                  )}
                  <p className="text-sm text-slate-500 mt-0.5">
                    {[current.company.legalName, current.company.siren && `SIREN ${current.company.siren}`, current.company.size].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Link
                  href={`/companies/${current.company.id}`}
                  target="_blank"
                  className="shrink-0 rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-slate-50"
                >
                  Fiche complète ↗
                </Link>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className={`${pill} ${pipelineStatusSolid[current.company.status].bg} ${pipelineStatusSolid[current.company.status].text}`}>
                  {pipelineStatusLabels[current.company.status]}
                </span>
                {current.company.relevance && (
                  <span className={`${pill} ${companyRelevanceColors[current.company.relevance].bg} ${companyRelevanceColors[current.company.relevance].text}`}>
                    Pertinence : {companyRelevanceLabels[current.company.relevance]}
                  </span>
                )}
                {current.company.sector && <span className={`${pill} bg-blue-50 text-blue-900`}>{current.company.sector}</span>}
                {current.company.cms && (
                  <span className={`${pill} ${companyCmsColors[current.company.cms].bg} ${companyCmsColors[current.company.cms].text}`}>
                    {companyCmsLabels[current.company.cms]}
                  </span>
                )}
                {current.company.score != null && <span className={`${pill} bg-slate-100 text-slate-700`}>Score {current.company.score}</span>}
              </div>

              <div className="rounded-xl border border-black/10 p-4 flex flex-col gap-3">
                {editingContact ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveContact(new FormData(e.currentTarget));
                    }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                  >
                    <input name="name" required autoFocus defaultValue={current.contact?.name ?? ""} placeholder="Nom du contact" className={field} />
                    <input name="role" defaultValue={current.contact?.role ?? ""} placeholder="Fonction" className={field} />
                    <input name="phone" defaultValue={current.contact?.phone ?? ""} placeholder="Téléphone" className={field} />
                    <input name="email" type="email" defaultValue={current.contact?.email ?? ""} placeholder="Email" className={field} />
                    <div className="sm:col-span-2 flex items-center gap-3">
                      <button className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">Enregistrer le contact</button>
                      <button type="button" onClick={() => setEditingContact(false)} className="text-sm text-slate-600 hover:underline">
                        Annuler <span className="opacity-60">Échap</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      {current.contact ? (
                        <div>
                          <p className="text-slate-900">
                            {channel === "CALL" ? "Demander " : channel === "EMAIL" ? "Écrire à " : "Contacter "}
                            <strong>{current.contact.name}</strong>
                          </p>
                          {current.contact.role && <p className="text-sm text-slate-500">{current.contact.role}</p>}
                        </div>
                      ) : (
                        <p className="text-sm text-amber-700 font-medium">Aucun contact enregistré.</p>
                      )}
                      <button type="button" onClick={() => setEditingContact(true)} className="shrink-0 text-sm text-blue-800 hover:underline">
                        {current.contact ? "Modifier" : "Ajouter"} <Kbd>E</Kbd>
                      </button>
                    </div>

                    <div className="flex flex-col gap-1">
                      {phone ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`${channel === "CALL" ? "text-3xl" : "text-xl"} font-bold tracking-tight tabular-nums`}>{phone}</span>
                          <button type="button" onClick={() => flash("phone", phone)} className="rounded-md border border-black/15 px-2.5 py-1 text-sm hover:bg-slate-50">
                            {copied === "phone" ? "Copié" : "Copier"}
                          </button>
                          {isMobile(phone) && <span className="text-xs text-slate-500">mobile</span>}
                        </div>
                      ) : (
                        channel === "CALL" && <span className="text-red-600 font-medium">Pas de numéro — ajoute-le (E)</span>
                      )}
                      {email ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`${channel === "EMAIL" ? "text-xl font-semibold" : "text-sm text-slate-700"} break-all`}>{email}</span>
                          <button type="button" onClick={() => flash("email", email)} className="rounded-md border border-black/15 px-2.5 py-1 text-xs hover:bg-slate-50">
                            {copied === "email" ? "Copié" : "Copier"}
                          </button>
                        </div>
                      ) : (
                        channel === "EMAIL" && <span className="text-red-600 font-medium">Pas d&apos;email — ajoute-le (E)</span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {express.map((x) =>
                        x.href ? (
                          <a key={x.label} href={x.href} className={`${expressBtn} ${x.className}`}>
                            {x.label} <Kbd dark>{x.key}</Kbd>
                          </a>
                        ) : (
                          <button key={x.label} type="button" onClick={x.onClick} className={`${expressBtn} ${x.className}`}>
                            {x.label} {x.key && <Kbd dark>{x.key}</Kbd>}
                          </button>
                        )
                      )}
                    </div>

                    {expressPending && (
                      <div className="rounded-lg border-2 border-amber-300 bg-amber-50 px-3 py-2.5 flex items-center gap-3 flex-wrap text-sm">
                        <span className="text-amber-900">{expressPending.label}. C&apos;est envoyé ?</span>
                        <button type="button" onClick={confirmExpress} className="rounded-md bg-amber-600 text-white font-semibold px-3 py-1.5 hover:bg-amber-700">
                          Oui, noter{expressPending.kind === "EMAIL" || expressPending.kind === "LINKEDIN" ? " + planifier la relance" : ""} <Kbd dark>↵</Kbd>
                        </button>
                        <button type="button" onClick={() => setExpressPending(null)} className="text-amber-900 hover:underline">
                          Non
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {current.company.linkedin && (
                        <a className="text-blue-800 hover:underline" href={current.company.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn société</a>
                      )}
                      {current.contact && current.contact.name !== "Contact" && (
                        <a className="text-blue-800 hover:underline" href={linkedinSearch} target="_blank" rel="noopener noreferrer">
                          Chercher {current.contact.name.split(" ")[0]} sur LinkedIn
                        </a>
                      )}
                      {current.company.siren && (
                        <>
                          <a className="text-blue-800 hover:underline" href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Annuaire des entreprises
                          </a>
                          <a className="text-blue-800 hover:underline" href={`https://www.pappers.fr/recherche?q=${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Pappers
                          </a>
                        </>
                      )}
                      {current.company.instagram && (
                        <a className="text-blue-800 hover:underline" href={current.company.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>
                      )}
                    </div>
                  </>
                )}
              </div>

              <dl className="grid grid-cols-3 rounded-xl border border-black/10 overflow-hidden">
                <Stat label="Produits" value={current.company.productCount?.toLocaleString("fr-FR")} />
                <Stat label="Prix moyen" value={current.company.avgPrice != null ? euros(current.company.avgPrice) : null} />
                <Stat label="CA" value={current.company.revenue != null ? shortRevenue(current.company.revenue) : null} last />
                <Stat label="Visites / mois" value={current.company.monthlyVisits != null ? `~${current.company.monthlyVisits.toLocaleString("fr-FR")}` : null} bottom />
                <Stat label="Effectif" value={current.company.size} bottom />
                <Stat label="Ville" value={current.company.city} bottom last />
              </dl>

              <div className="flex flex-col gap-3">
                <h3 className="text-xs font-bold tracking-widest text-slate-400 uppercase">Résultat</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {outcomes.map((o, i) => (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => choose(o)}
                      className={`flex items-center justify-between gap-3 rounded-lg border-2 bg-white px-3.5 py-2.5 text-left transition-colors ${TONE[o.tone]} ${
                        active?.key === o.key ? "ring-2 ring-offset-1 ring-blue-500" : ""
                      }`}
                    >
                      <span className="flex flex-col">
                        <span className="font-semibold">{o.label}</span>
                        <span className="text-xs text-slate-500">{o.input === "demo" && googleReady ? "Démo + invitation Google Meet" : o.hint}</span>
                      </span>
                      <Kbd>{i + 1}</Kbd>
                    </button>
                  ))}
                </div>

                {active && (
                  <form
                    ref={formRef}
                    key={`${current.id}-${active.key}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      submit(active, new FormData(e.currentTarget));
                    }}
                    className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 flex flex-col gap-3"
                  >
                    <p className="font-semibold text-blue-950">
                      {active.input === "demo" ? "Planifier la démo" : active.input === "callback" ? "Quand rappeler ?" : "Pourquoi pas intéressé ?"}
                    </p>
                    {(active.input === "demo" || active.input === "callback") && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="date"
                          name="date"
                          required
                          autoFocus
                          defaultValue={active.input === "demo" ? defaultDemoDate : defaultCallbackDate}
                          className={field}
                        />
                        <input type="time" name="time" required defaultValue="10:00" className={field} />
                        {active.input === "demo" && (
                          <select name="minutes" defaultValue="30" className={field} aria-label="Durée">
                            <option value="30">30 min</option>
                            <option value="45">45 min</option>
                            <option value="60">1 h</option>
                          </select>
                        )}
                      </div>
                    )}
                    {active.input === "demo" && (
                      <>
                        <input name="email" type="email" defaultValue={email ?? ""} placeholder="Email du prospect (pour l'invitation)" className={field} />
                        {googleReady ? (
                          <div className="flex items-center gap-3 flex-wrap text-sm">
                            <label className="flex items-center gap-2">
                              <input type="checkbox" name="meet" defaultChecked />
                              Créer l&apos;événement Google Agenda avec Google Meet et envoyer l&apos;invitation
                            </label>
                            <button
                              type="button"
                              onClick={(e) => runExpress("MEET_NOW", new FormData(e.currentTarget.form ?? undefined))}
                              className="rounded-md border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-50"
                            >
                              Réunion Meet maintenant
                            </button>
                          </div>
                        ) : (
                          <p className="text-sm text-slate-600">
                            <Link href="/calendar" className="text-blue-800 underline">Connecte Google Agenda</Link> pour envoyer automatiquement
                            l&apos;invitation Google Meet au prospect.
                          </p>
                        )}
                      </>
                    )}
                    {active.input === "reason" && (
                      <textarea
                        autoFocus
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={2}
                        placeholder="Raison (optionnel) : déjà équipé, pas le budget…"
                        className={field}
                      />
                    )}
                    <div className="flex items-center gap-3">
                      <button type="submit" className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">
                        Valider <span className="opacity-60 font-normal">⌘↵</span>
                      </button>
                      <button type="button" onClick={() => setActive(null)} className="text-sm text-slate-600 hover:underline">
                        Annuler <span className="opacity-60">Échap</span>
                      </button>
                    </div>
                  </form>
                )}

                {active?.input !== "reason" && (
                  <textarea
                    id="cockpit-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    placeholder="Note (optionnelle) — ajoutée à l'historique avec le résultat"
                    className="rounded-lg border border-black/15 px-3 py-2 text-sm"
                  />
                )}

                <div className="flex items-center gap-2 text-sm">
                  <button type="button" onClick={skip} disabled={queue.length < 2} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40">
                    Passer <Kbd>S</Kbd>
                  </button>
                  <button type="button" onClick={postpone} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                    Reporter à demain <Kbd>D</Kbd>
                  </button>
                </div>
              </div>
            </section>

            <aside className="flex flex-col gap-4">
              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">{channel === "CALL" ? "Script d'appel" : "Message"}</h3>
                  {channelTemplates.length > 0 && (
                    <select
                      value={templateId}
                      onChange={(e) => setTemplateChoice(e.target.value)}
                      className="rounded-md border border-black/15 px-2 py-1 text-sm max-w-[55%]"
                      aria-label="Modèle"
                    >
                      {channelTemplates.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  )}
                </div>
                {template ? (
                  <>
                    {channel === "EMAIL" && (
                      <p className="text-sm">
                        <span className="text-slate-500">Objet : </span>
                        <span className="font-medium">{fillTemplateNodes(template.subject, vars)}</span>
                      </p>
                    )}
                    <div className="rounded-xl bg-slate-50 border border-black/5 p-4 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800">
                      {fillTemplateNodes(template.body, vars)}
                    </div>
                    {channel !== "CALL" && (
                      <button type="button" onClick={() => flash("body", fillTemplate(template.body, vars))} className="self-start rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-slate-50">
                        {copied === "body" ? "Message copié" : "Copier le message"}
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-slate-500">
                    Aucun modèle pour ce canal.{" "}
                    <Link href="/gestion#modeles" className="text-blue-800 hover:underline">Créer un modèle</Link>
                  </p>
                )}
              </section>

              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <h3 className="font-semibold">Historique</h3>
                {current.notes && <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">Tâche : {current.notes}</p>}
                {current.company.notes && <p className="text-sm text-slate-600 italic">{current.company.notes}</p>}
                {current.history.length === 0 ? (
                  <p className="text-sm text-slate-500">Premier contact avec cette entreprise.</p>
                ) : (
                  <ol className="flex flex-col gap-2.5">
                    {current.history.map((h) => (
                      <li key={h.id} className="text-sm border-l-2 border-slate-200 pl-3">
                        <p className="text-xs text-slate-500">
                          {format(new Date(h.date), "d MMM yyyy", { locale: fr })} · {interactionTypeLabels[h.type]}
                          {h.authorName ? ` · ${h.authorName}` : ""}
                        </p>
                        <p className="text-slate-800 whitespace-pre-wrap">{h.content}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {queue.length > 1 && (
                <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-2">
                  <h3 className="font-semibold">Ensuite</h3>
                  <ol className="flex flex-col gap-1 text-sm">
                    {queue.slice(1, 6).map((q) => (
                      <li key={q.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {q.company.name}
                          {q.contact && <span className="text-slate-400"> · {q.contact.name}</span>}
                        </span>
                        {q.overdue && <span className="text-xs text-red-600 shrink-0">en retard</span>}
                      </li>
                    ))}
                    {queue.length > 6 && <li className="text-slate-400">+ {queue.length - 6} autre(s)</li>}
                  </ol>
                </section>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

function Kbd({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={`inline-flex min-w-5 items-center justify-center rounded border px-1 py-px font-mono text-[11px] leading-none ${
        dark ? "border-white/40 text-white/90" : "border-black/20 bg-white text-slate-500"
      }`}
    >
      {children}
    </kbd>
  );
}

function Stat({ label, value, bottom = false, last = false }: { label: string; value: string | null | undefined; bottom?: boolean; last?: boolean }) {
  return (
    <div className={`px-4 py-3 ${last ? "" : "border-r"} ${bottom ? "" : "border-b"} border-black/10`}>
      <dd className="text-lg font-bold text-slate-900 tabular-nums">{value || "—"}</dd>
      <dt className="text-xs text-slate-500">{label}</dt>
    </div>
  );
}
