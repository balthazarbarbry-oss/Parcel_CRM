import { companyCmsLabels } from "@/lib/labels";
import { ROLE_LABELS } from "@/lib/rolePitch";
import { TARGET_CMS, TARGET_ROLES, type Targeted } from "@/lib/templateTarget";

/** Cases « fonctions » et « CMS » d'un modèle (champs `roles` et `cms` du formulaire) : rien de coché = pour tous. */
export function TemplateTargetFields({ roles = [], cms = [] }: Targeted) {
  const box = "inline-flex items-center gap-1.5 text-sm text-slate-700";
  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3" data-testid="template-targets">
      <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Proposé d&apos;office pour</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="w-full text-xs text-slate-500">Fonction du contact (rien de coché : toutes)</span>
        {TARGET_ROLES.map((r) => (
          <label key={r} className={box}>
            <input type="checkbox" name="roles" value={r} defaultChecked={roles.includes(r)} />
            {ROLE_LABELS[r]}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="w-full text-xs text-slate-500">CMS de la boutique (rien de coché : tous)</span>
        {TARGET_CMS.map((c) => (
          <label key={c} className={box}>
            <input type="checkbox" name="cms" value={c} defaultChecked={cms.includes(c)} />
            {companyCmsLabels[c]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
