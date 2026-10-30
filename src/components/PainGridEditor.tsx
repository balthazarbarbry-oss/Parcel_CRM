import { Trash2 } from "lucide-react";
import { addPainProblem, addPainSegment, deletePainProblem, deletePainSegment, renamePainSegment, updatePainProblem, updatePainSegmentInfo } from "@/app/actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PainCsvImport } from "@/components/PainCsvImport";
import { PAIN_MOMENTS, byMoment, childrenOf, rootFor, subtree, type PainNode } from "@/lib/painPoints";
import { btn, field, textarea } from "@/lib/ui";

/**
 * Gestion › Pain points : la grille des problèmes récurrents, par secteur du CRM › sous-secteur › sous-sous-secteur.
 * Les problèmes d'un segment valent aussi pour ses sous-segments (une fiche « VTT » voit ceux de « Vélo » et de « Sport & outdoor »).
 */
export function PainGridEditor({ grid, sectors }: { grid: PainNode[]; sectors: string[] }) {
  const extraRoots = childrenOf(grid, null).filter((n) => !sectors.some((s) => s.trim().toLowerCase() === n.name.trim().toLowerCase()));
  return (
    <section className="flex max-w-4xl flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5" data-testid="pain-grid">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">Pain points</h2>
          <p className="mt-1 text-sm text-slate-600">
            Les problèmes de vente que Parcel résout, par secteur puis sous-secteur (Sport & outdoor › Vélo › VTT). Ceux d&apos;un segment valent pour ses sous-segments.
          </p>
        </div>
        <PainCsvImport />
      </div>
      {sectors.map((name) => {
        const root = rootFor(grid, name);
        return <SegmentBlock key={name} name={name} node={root ?? null} target={root?.id ?? `sector:${name}`} grid={grid} />;
      })}
      {extraRoots.map((n) => (
        <SegmentBlock key={n.id} name={n.name} node={n} target={n.id} grid={grid} />
      ))}
    </section>
  );
}

function SegmentBlock({ name, node, target, grid, depth = 0 }: { name: string; node: PainNode | null; target: string; grid: PainNode[]; depth?: number }) {
  const total = node ? [...subtree(grid, node.id)].reduce((n, id) => n + (grid.find((x) => x.id === id)?.problems.length ?? 0), 0) : 0;
  const children = node ? childrenOf(grid, node.id) : [];
  return (
    <details className={depth === 0 ? "rounded-lg border border-slate-200 px-3 py-2" : "border-l-2 border-slate-200 pl-3"} open={depth > 0 || undefined} data-keep-open data-testid={`pain-segment-${name}`}>
      <summary className="cursor-pointer py-1 text-sm font-semibold text-slate-900">
        {name} <span className="font-normal text-slate-400">· {total} problème{total > 1 ? "s" : ""}</span>
        {node?.fit && <span className="font-normal text-slate-400"> · pertinence {node.fit.toLowerCase()}</span>}
      </summary>
      <div className="mt-2 flex flex-col gap-3 pb-1">
        {node && depth === 0 && (
          <form action={updatePainSegmentInfo.bind(null, node.id)} className="flex flex-wrap items-start gap-2" data-testid="pain-sector-info">
            <input name="fit" defaultValue={node.fit ?? ""} placeholder="Pertinence pour Parcel…" aria-label={`Pertinence de ${name} pour Parcel`} className={`${field} h-8 w-48`} />
            <textarea name="caution" defaultValue={node.caution ?? ""} rows={1} placeholder="Vigilance propre au secteur…" aria-label={`Vigilance : ${name}`} className={`${textarea} min-h-8 min-w-0 flex-1 text-sm`} />
            <button className={btn("ghost", "sm")}>Enregistrer</button>
          </form>
        )}
        {node && depth > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <form action={renamePainSegment.bind(null, node.id)} className="flex flex-wrap items-center gap-2">
              <input name="name" defaultValue={node.name} aria-label="Nom du segment" className={`${field} h-8 w-48`} />
              <button className={btn("ghost", "sm")}>Renommer</button>
            </form>
            <ConfirmButton action={deletePainSegment.bind(null, node.id)} message={`Supprimer « ${node.name} » et ses sous-segments ? Les fiches gardent le texte des problèmes retenus.`} className={btn("ghost", "sm")}>
              Supprimer le segment
            </ConfirmButton>
          </div>
        )}
        {node?.problems.length ? (
          <ul className="flex flex-col gap-1.5">
            {byMoment(node.problems).map((p) => (
              <li key={p.id} className="flex items-start gap-2">
                {/* Le détail (description, question, apport) reste replié : il part avec « Enregistrer » même fermé. */}
                <form action={updatePainProblem.bind(null, p.id)} className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <select name="moment" defaultValue={p.moment ?? ""} aria-label="Moment d'achat" className={`${field} h-8 w-40 shrink-0`}>
                      <option value="">Moment…</option>
                      {PAIN_MOMENTS.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                    <input name="text" defaultValue={p.text} aria-label="Problème" className={`${field} h-8 min-w-0 flex-1`} />
                    <button className={btn("ghost", "sm")}>Enregistrer</button>
                  </div>
                  <details className="text-xs">
                    <summary className="cursor-pointer text-slate-500">Description, question de découverte, apport de Parcel</summary>
                    <div className="mt-1.5 grid gap-1.5">
                      <textarea name="description" defaultValue={p.description ?? ""} rows={2} placeholder="Ce que vit le client…" aria-label="Description" className={`${textarea} text-sm`} />
                      <textarea name="question" defaultValue={p.question ?? ""} rows={1} placeholder="Question de découverte…" aria-label="Question de découverte" className={`${textarea} text-sm`} />
                      <textarea name="answer" defaultValue={p.answer ?? ""} rows={2} placeholder="Ce que Parcel apporte…" aria-label="Apport de Parcel" className={`${textarea} text-sm`} />
                    </div>
                  </details>
                </form>
                <form action={deletePainProblem.bind(null, p.id)}>
                  <button title="Supprimer le problème" aria-label={`Supprimer : ${p.text}`} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600">
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">Aucun problème à ce niveau.</p>
        )}
        <form action={addPainProblem.bind(null, target)} className="flex flex-wrap gap-2">
          <input name="text" required placeholder={`Problème récurrent de « ${name} »…`} aria-label={`Nouveau problème pour ${name}`} className={`${field} h-8 min-w-0 flex-1`} />
          <button className={btn("secondary", "sm")}>Ajouter le problème</button>
        </form>
        {children.map((c) => (
          <SegmentBlock key={c.id} name={c.name} node={c} target={c.id} grid={grid} depth={depth + 1} />
        ))}
        <form action={addPainSegment.bind(null, target)} className="flex flex-wrap gap-2">
          <input name="name" required placeholder={depth === 0 ? "Sous-secteur (ex. Vélo)…" : "Sous-segment (ex. VTT)…"} aria-label={`Nouveau sous-segment de ${name}`} className={`${field} h-8 max-w-full sm:w-64`} />
          <button className={btn("ghost", "sm")}>+ Sous-segment</button>
        </form>
      </div>
    </details>
  );
}
