"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { openCycleTask, recordCycleOutcome, undoProspectAction } from "@/app/actions";
import { CycleTaskForm } from "@/components/CycleTaskForm";
import { REFUSAL_REASONS, type UndoToken } from "@/lib/outcomes";
import type { CycleStage } from "@/lib/salesCycle";
import { cleanHref, formatPhone, shortUrl } from "@/lib/format";
import { TIER_COLORS, TIER_HINTS, type Tier } from "@/lib/tierRules";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import type { CompanyRelevance } from "@/generated/prisma";

export type ListRow = {
  id: string;
  name: string;
  website: string | null;
  city: string | null;
  category: string;
  tier: Tier | null;
  namedDecider: boolean;
  /** Le client auquel elle ressemble (liste « Comme nos clients »). */
  lookalike?: string | null;
  relevance: CompanyRelevance | null;
  stage: CycleStage | null;
  /** Message à envoyer d'après ce que le contact a déjà reçu (LinkedIn 1 : la demande de connexion). */
  step: CycleStage | null;
  stageLabel: string | null;
  channel: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP" | null;
  /** « Aujourd'hui », « En retard (lun. 13 oct.) », « À démarrer »… */
  when: string;
  late: boolean;
  tries: number;
  contact: { name: string; role: string | null; phone: string | null; email: string | null } | null;
};

const action = "inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors disabled:opacity-40";
const TONES = {
  meeting: `${action} bg-emerald-50 text-emerald-900 ring-emerald-300 hover:bg-emerald-100`,
  mail: `${action} bg-white text-blue-900 ring-blue-200 hover:bg-blue-50`,
  wait: `${action} bg-white text-amber-900 ring-amber-200 hover:bg-amber-50`,
  no: `${action} bg-white text-red-800 ring-red-200 hover:bg-red-50`,
  plain: `${action} bg-white text-slate-700 ring-slate-200 hover:bg-slate-50`,
};

/**
 * Une liste à prospecter : toutes ses entreprises d'un coup, avec les résultats du cycle à portée de clic (pas de fiche à ouvrir l'une après l'autre).
 * `stay` (Top Targets) : une fiche traitée reste affichée, avec sa nouvelle étape.
 */
export function CycleListTable({ rows, showCategory, stay = false }: { rows: ListRow[]; showCategory: boolean; stay?: boolean }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [planning, setPlanning] = useState<string | null>(null);
  const [refusing, setRefusing] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string; undo?: UndoToken; id?: string } | null>(null);
  const [pending, start] = useTransition();
  const visible = stay ? rows : rows.filter((r) => !hidden.has(r.id));

  const hide = (id: string, on: boolean) =>
    setHidden((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function outcome(r: ListRow, key: string, reason = "") {
    hide(r.id, true);
    setRefusing(null);
    start(async () => {
      try {
        const res = await recordCycleOutcome(r.id, key, "", reason);
        setToast({ ok: true, text: `${r.name} — ${res.summary}`, undo: res.undo, id: r.id });
        router.refresh();
      } catch (e) {
        hide(r.id, false);
        setToast({ ok: false, text: e instanceof Error ? e.message : "Enregistrement impossible" });
      }
    });
  }

  function open(r: ListRow) {
    start(async () => {
      try {
        const t = await openCycleTask(r.id);
        router.push(`/prospecter?canal=${t.channel}&who=all&focus=${t.id}`);
      } catch (e) {
        setToast({ ok: false, text: e instanceof Error ? e.message : "Ouverture impossible" });
      }
    });
  }

  function undo() {
    const t = toast;
    if (!t?.undo) return;
    setToast(null);
    start(async () => {
      try {
        await undoProspectAction(t.undo!);
        if (t.id) hide(t.id, false);
        router.refresh();
      } catch (e) {
        setToast({ ok: false, text: e instanceof Error ? e.message : "Annulation impossible" });
      }
    });
  }

  if (!visible.length) return <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">Rien à traiter dans cette liste aujourd&apos;hui.</p>;

  return (
    <>
      <ul className="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white" data-testid="cycle-list">
        {visible.map((r) => (
          <li key={r.id} className="group relative flex flex-col gap-2 px-4 py-2.5" data-company={r.id} data-stage={r.stage ?? ""}>
            {/* Deux lignes : l'entreprise et son étape, puis le contact et le reste en petit. Les actions à droite, au survol. */}
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  {r.tier && (
                    <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${TIER_COLORS[r.tier]}`} title={TIER_HINTS[r.tier]} data-tier={r.tier}>
                      {r.tier}
                    </span>
                  )}
                  <Link href={`/companies/${r.id}`} className="font-semibold text-slate-900 hover:text-blue-800 hover:underline">
                    {r.name}
                  </Link>
                  {r.lookalike && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-200" title="Même secteur, plateforme et taille comparable">
                      ⭐ comme {r.lookalike}
                    </span>
                  )}
                  {r.tier === "A" && !r.namedDecider && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900" title="Gros potentiel : trouve le dirigeant ou le responsable e-commerce avant d'écrire">
                      Décideur à trouver
                    </span>
                  )}
                  {r.stageLabel && (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${r.channel === "CALL" ? "bg-violet-100 text-violet-900" : r.channel === "LINKEDIN" ? "bg-sky-100 text-sky-900" : r.channel === "WHATSAPP" ? "bg-green-100 text-green-900" : "bg-red-50 text-red-800"}`}>
                      {r.stageLabel}
                      {r.channel === "CALL" && r.tries > 0 ? ` · essai ${r.tries + 1}` : ""}
                    </span>
                  )}
                  <span className={`text-xs ${r.late ? "font-semibold text-amber-700" : "text-slate-500"}`}>{r.when}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                  {r.contact ? (
                    <span>
                      <span className="font-medium text-slate-700">{r.contact.name}</span>
                      {r.contact.role ? ` · ${r.contact.role}` : ""}
                    </span>
                  ) : (
                    <span>Aucun contact</span>
                  )}
                  {r.contact?.phone && (
                    <a href={`tel:${r.contact.phone.replace(/\s/g, "")}`} className="font-semibold tabular-nums text-blue-900 hover:underline">
                      {formatPhone(r.contact.phone)}
                    </a>
                  )}
                  {r.contact?.email && <span>{r.contact.email}</span>}
                  {/* Pertinence modifiable ici : « Peu » archive la fiche, « Non évaluée » la renvoie dans Tri (elle quitte alors la liste). */}
                  <RelevanceSelect companyId={r.id} relevance={r.relevance} table />
                  {showCategory && <span>{r.category}</span>}
                  {r.website && (
                    <a href={cleanHref(r.website)} target="_blank" rel="noopener noreferrer" className="hover:text-blue-800 hover:underline">
                      {shortUrl(r.website)} ↗
                    </a>
                  )}
                  {r.city && <span>{r.city}</span>}
                </div>
              </div>
              <div className={`flex shrink-0 flex-wrap items-center gap-1.5 md:justify-end ${refusing === r.id || planning === r.id ? "" : "hover-reveal"}`}>
                {r.channel === "CALL" && (
                  <>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.meeting} title="Ouvre l'appel dans le cockpit pour réserver le meeting">Meeting</button>
                    <button type="button" disabled={pending} onClick={() => outcome(r, "WANTS_MAIL")} className={TONES.mail}>Veut un mail</button>
                    <button type="button" disabled={pending} onClick={() => outcome(r, "NO_ANSWER")} className={TONES.wait}>Pas de réponse</button>
                    <button type="button" disabled={pending} onClick={() => setRefusing(refusing === r.id ? null : r.id)} aria-expanded={refusing === r.id} className={TONES.no} title="Choisis le motif : l'entreprise passe en Perdu (mauvaise personne : contact suivant)">Pas intéressé</button>
                  </>
                )}
                {r.channel === "EMAIL" && (
                  <>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.mail} title="Ouvre le mail dans le cockpit (modèles, brouillon Gmail)">✉ Écrire</button>
                    <button type="button" disabled={pending} onClick={() => outcome(r, "SENT")} className={TONES.plain}>Mail envoyé</button>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.meeting}>Meeting</button>
                    <button type="button" disabled={pending} onClick={() => setRefusing(refusing === r.id ? null : r.id)} aria-expanded={refusing === r.id} className={TONES.no} title="Choisis le motif : l'entreprise passe en Perdu (mauvaise personne : contact suivant)">Pas intéressé</button>
                  </>
                )}
                {r.channel === "WHATSAPP" && (
                  <>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.mail} title="Ouvre WhatsApp dans le cockpit (message du modèle pré-rempli)">🟢 Ouvrir</button>
                    <button type="button" disabled={pending} onClick={() => outcome(r, "SENT")} className={TONES.plain} title="Un seul message, sans relance">
                      Message envoyé
                    </button>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.meeting}>Meeting</button>
                    <button type="button" disabled={pending} onClick={() => setRefusing(refusing === r.id ? null : r.id)} aria-expanded={refusing === r.id} className={TONES.no} title="Choisis le motif : l'entreprise passe en Perdu">Pas intéressé</button>
                  </>
                )}
                {r.channel === "LINKEDIN" && (
                  <>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.mail} title="Ouvre LinkedIn dans le cockpit (profil, message du modèle)">in Ouvrir</button>
                    <button type="button" disabled={pending} onClick={() => outcome(r, r.step === "LINKEDIN_1" ? "INVITE_SENT" : "SENT")} className={TONES.plain}>
                      {r.step === "LINKEDIN_1" ? "Demande envoyée" : "Message envoyé"}
                    </button>
                    <button type="button" disabled={pending} onClick={() => open(r)} className={TONES.meeting}>Meeting</button>
                    <button type="button" disabled={pending} onClick={() => setRefusing(refusing === r.id ? null : r.id)} aria-expanded={refusing === r.id} className={TONES.no} title="Choisis le motif : l'entreprise passe en Perdu">Pas intéressé</button>
                  </>
                )}
                <button type="button" onClick={() => setPlanning(planning === r.id ? null : r.id)} aria-expanded={planning === r.id} aria-label="Tâche datée" title="Tâche datée" className={TONES.plain}>
                  📅
                </button>
              </div>
            </div>
            {refusing === r.id && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Motif du refus" data-testid="list-reasons">
                <span className="text-xs font-semibold text-slate-500">Motif :</span>
                {REFUSAL_REASONS.map((x) => (
                  <button key={x.key} type="button" disabled={pending} onClick={() => outcome(r, "NOT_INTERESTED", x.key)} className={TONES.no} title={x.hint}>
                    {x.label}
                  </button>
                ))}
              </div>
            )}
            {planning === r.id && (
              <CycleTaskForm
                companyId={r.id}
                initialStage={r.stage ?? "COLD_CALL"}
                onDone={(text) => {
                  hide(r.id, true);
                  setPlanning(null);
                  setToast({ ok: true, text: `${r.name} — ${text}` });
                }}
              />
            )}
          </li>
        ))}
      </ul>
      {toast && (
        <div role="status" className={`fixed bottom-4 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ${toast.ok ? "bg-slate-900 text-white" : "bg-red-700 text-white"}`}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={undo} className="font-semibold underline">
              Annuler
            </button>
          )}
          <button type="button" onClick={() => setToast(null)} aria-label="Fermer" className="px-1 text-white/70 hover:text-white">
            ✕
          </button>
        </div>
      )}
    </>
  );
}
