import { Trash2 } from "lucide-react";
import { addPainProblem, addPainSegment, deletePainProblem, deletePainSegment, renamePainSegment, updatePainProblem } from "@/app/actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { childrenOf, rootFor, subtree, type PainNode } from "@/lib/painPoints";
import { btn, field } from "@/lib/ui";

/**
 * Gestion › Pain points : la grille des problèmes récurrents, par secteur du CRM › sous-secteur › sous-sous-secteur.
 * Les problèmes d'un segment valent aussi pour ses sous-segments (une fiche « VTT » voit ceux de « Vélo » et de « Sport & outdoor »).
 */
export function PainGridEditor({ grid, sectors }: { grid: PainNode[]; sectors: string[] }) {
  const extraRoots = childrenOf(grid, null).filter((n) => !sectors.some((s) => s.trim().toLowerCase() === n.name.trim().toLowerCase()));
  return (
    <section className="flex max-w-4xl flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5" data-testid="pain-grid">
      <div>
        <h2 className="text-lg font-medium">Pain points</h2>
        <p className="mt-1 text-sm text-slate-600">
          Les gros problèmes de vente que Parcel résout, rangés par secteur puis par sous-secteur (Sport & outdoor › Vélo › VTT). Les problèmes d&apos;un segment valent
          pour ses sous-segments. Sur chaque fiche, partie « Pain points » : on choisit le segment, on coche les problèmes et on les précise.
        </p>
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
      </summary>
      <div className="mt-2 flex flex-col gap-3 pb-1">
        {node && depth > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <form action={renamePainSegment.bind(null, node.id)} className="flex items-center gap-2">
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
            {node.problems.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <form action={updatePainProblem.bind(null, p.id)} className="flex min-w-0 flex-1 items-center gap-2">
                  <input name="text" defaultValue={p.text} aria-label="Problème" className={`${field} h-8 min-w-0 flex-1`} />
                  <button className={btn("ghost", "sm")}>Enregistrer</button>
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
        <form action={addPainProblem.bind(null, target)} className="flex gap-2">
          <input name="text" required placeholder={`Problème récurrent de « ${name} »…`} aria-label={`Nouveau problème pour ${name}`} className={`${field} h-8 min-w-0 flex-1`} />
          <button className={btn("secondary", "sm")}>Ajouter le problème</button>
        </form>
        {children.map((c) => (
          <SegmentBlock key={c.id} name={c.name} node={c} target={c.id} grid={grid} depth={depth + 1} />
        ))}
        <form action={addPainSegment.bind(null, target)} className="flex gap-2">
          <input name="name" required placeholder={depth === 0 ? "Sous-secteur (ex. Vélo)…" : "Sous-segment (ex. VTT)…"} aria-label={`Nouveau sous-segment de ${name}`} className={`${field} h-8 w-64`} />
          <button className={btn("ghost", "sm")}>+ Sous-segment</button>
        </form>
      </div>
    </details>
  );
}
