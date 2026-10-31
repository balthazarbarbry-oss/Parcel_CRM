"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { addCompanyPain, removeCompanyPain, setCompanyPainNote, setCompanyPainSegment, toggleCompanyPain } from "@/app/actions";
import { byMoment, childrenOf, gridProblem, painText, pathTo, rootFor, type CompanyPain, type PainNode } from "@/lib/painPoints";
import { btn, field, fieldLabel, textarea } from "@/lib/ui";
import { errorText } from "@/lib/format";

/**
 * Pain points de la fiche : segment de la grille (secteur › sous-secteur › …), problèmes récurrents du segment et de ses parents à cocher,
 * pain points écrits à la main (ajoutables à la grille par un administrateur), et une note de précision pour chacun.
 */
export function PainPoints({
  companyId,
  sector,
  grid,
  segmentId: initialSegment,
  points: initialPoints,
  canEditGrid,
}: {
  companyId: string;
  sector: string | null;
  grid: PainNode[];
  segmentId: string | null;
  points: CompanyPain[];
  canEditGrid: boolean;
}) {
  const [state, setState] = useState({ segmentId: initialSegment, points: initialPoints });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [toGrid, setToGrid] = useState(false);

  // Sans segment choisi : la racine du secteur de la fiche, si la grille en a une.
  const segment = state.segmentId ?? rootFor(grid, sector)?.id ?? null;
  const path = pathTo(grid, segment);
  const run = (fn: () => Promise<{ segmentId: string | null; points: CompanyPain[] }>) =>
    start(async () => {
      setError(null);
      try {
        setState(await fn());
      } catch (e) {
        setError(errorText(e, "Enregistrement impossible"));
      }
    });
  const checked = new Set(state.points.map((p) => p.problemId).filter(Boolean));
  // Une liste par niveau : les racines, puis les sous-segments du segment choisi à chaque niveau.
  const levels = [childrenOf(grid, null), ...path.map((n) => childrenOf(grid, n.id))].filter((l) => l.length);

  return (
    <div className="flex flex-col gap-4" data-testid="pain-points">
      <div className="flex flex-col gap-1.5">
        <span className={fieldLabel}>Segment</span>
        {grid.length === 0 ? (
          <p className="text-sm text-slate-500">
            La grille est vide.{" "}
            {canEditGrid && (
              <Link href="/gestion#pain-points" className="font-semibold text-slate-900 underline">
                Créer les premiers segments et problèmes
              </Link>
            )}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {levels.map((options, i) => (
              <select
                key={i}
                value={path[i]?.id ?? ""}
                disabled={pending}
                aria-label={i === 0 ? "Secteur" : `Sous-segment ${i}`}
                onChange={(e) => run(() => setCompanyPainSegment(companyId, e.target.value || path[i - 1]?.id || ""))}
                className={field}
              >
                <option value="">{i === 0 ? "Secteur…" : "Préciser…"}</option>
                {options.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            ))}
          </div>
        )}
        {(path[0]?.fit || path[0]?.caution) && (
          <p className="text-xs text-slate-500" data-testid="pain-sector-info">
            {path[0].fit && (
              <>
                Pertinence pour Parcel : <strong className="font-semibold text-slate-700">{path[0].fit}</strong>
              </>
            )}
            {path[0].fit && path[0].caution && " · "}
            {path[0].caution}
          </p>
        )}
      </div>

      {path.some((n) => n.problems.length) && (
        <div className="flex flex-col gap-2">
          <span className={fieldLabel}>Problèmes récurrents du segment</span>
          {path.map(
            (n) =>
              n.problems.length > 0 && (
                <fieldset key={n.id} className="flex flex-col gap-1">
                  <legend className="mb-0.5 text-xs font-semibold text-slate-500">{n.name}</legend>
                  {/* Dans l'ordre du parcours d'achat ; la description et la question de découverte au survol. */}
                  {byMoment(n.problems).map((p, i, list) => (
                    <div key={p.id} className="flex flex-col">
                      {p.moment && p.moment !== list[i - 1]?.moment && <span className="mt-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">{p.moment}</span>}
                      <label className="flex items-start gap-2 text-sm text-slate-800" title={[p.description, p.question && `Question : ${p.question}`].filter(Boolean).join("\n") || undefined}>
                        <input type="checkbox" className="mt-0.5" checked={checked.has(p.id)} disabled={pending} onChange={(e) => run(() => toggleCompanyPain(companyId, p.id, e.target.checked))} />
                        {p.text}
                      </label>
                    </div>
                  ))}
                </fieldset>
              )
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className={fieldLabel}>Pain points de cette entreprise ({state.points.length})</span>
        {state.points.length === 0 && <p className="text-sm text-slate-400">Aucun pour l&apos;instant : coche ceux de la grille ou écris le tien.</p>}
        {state.points.map((p) => {
          const g = gridProblem(grid, p.problemId);
          return (
            <div key={p.id} className="flex flex-col gap-1.5 rounded-lg bg-slate-50 px-3 py-2" data-testid="company-pain">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">
                  {painText(grid, p)}
                  <span className="ml-2 text-xs font-normal text-slate-400">{p.problemId ? "grille" : "à la main"}</span>
                </p>
                <button type="button" disabled={pending} onClick={() => run(() => removeCompanyPain(companyId, p.id))} title="Retirer" aria-label={`Retirer : ${p.text}`} className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                  <X aria-hidden className="h-4 w-4" />
                </button>
              </div>
              {/* À l'appel : la question qui fait parler le prospect de ce problème, et ce que Parcel y répond. */}
              {(g?.question || g?.answer) && (
                <div className="flex flex-col gap-0.5 text-xs text-slate-600" data-testid="pain-pitch">
                  {g.question && (
                    <p>
                      <span className="font-semibold text-slate-700">Question :</span> {g.question}
                    </p>
                  )}
                  {g.answer && (
                    <p>
                      <span className="font-semibold text-slate-700">Parcel :</span> {g.answer}
                    </p>
                  )}
                </div>
              )}
              <textarea
                defaultValue={p.note}
                rows={1}
                placeholder="Précision pour cette boutique (ex. 200 modèles de VTT, aucun guide de taille)…"
                aria-label={`Précision : ${p.text}`}
                onBlur={(e) => e.target.value.trim() !== p.note && run(() => setCompanyPainNote(companyId, p.id, e.target.value))}
                className={`${textarea} min-h-9 text-sm`}
              />
            </div>
          );
        })}
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            run(async () => {
              const r = await addCompanyPain(companyId, text, toGrid && segment ? segment : null);
              setText("");
              return r;
            });
          }}
        >
          <div className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Autre pain point…" aria-label="Nouveau pain point" className={`${field} min-w-0 flex-1`} />
            <button className={btn("secondary", "sm")} disabled={pending || !text.trim()}>
              Ajouter
            </button>
          </div>
          {canEditGrid && path.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={toGrid} onChange={(e) => setToGrid(e.target.checked)} />
              L&apos;ajouter aussi à la grille « {path[path.length - 1].name} »
            </label>
          )}
        </form>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {canEditGrid && (
        <Link href="/gestion#pain-points" className="self-start text-xs font-medium text-slate-500 hover:text-slate-900">
          Modifier la grille des pain points →
        </Link>
      )}
    </div>
  );
}
