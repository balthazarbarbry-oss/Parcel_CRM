import { companyCmsLabels } from "@/lib/labels";
import { ROLE_LABELS } from "@/lib/rolePitch";
import { TARGET_CMS, TARGET_ROLES, type Targeted } from "@/lib/templateTarget";
import { CYCLE, MAIL_STEP_LABELS } from "@/lib/salesCycle";
import { OTHER_SECTOR, STANDARD_SECTORS } from "@/lib/sectors";
import { TIERS, TIER_LABELS, TIER_NAMES } from "@/lib/tierRules";

/**
 * Étape du schéma, cases « Tiers », « secteurs », « fonctions » et « CMS » d'un modèle (champs `stage`, `tiers`, `sectors`, `roles` et `cms` du formulaire) :
 * rien de coché = pour tous. `channel` : seules les étapes de ce canal sont proposées.
 */
export function TemplateTargetFields({ roles = [], cms = [], sectors = [], tiers = [], stage = null, channel }: Targeted & { channel?: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP" }) {
  // Secteurs du CRM, plus ceux déjà cochés qui n'y sont plus (secteur ajouté à la main puis retiré).
  const sectorList = [...STANDARD_SECTORS.map((s) => s.name).filter((s) => s !== OTHER_SECTOR), ...sectors.filter((s) => !STANDARD_SECTORS.some((x) => x.name === s))];
  const box = "inline-flex items-center gap-1.5 text-sm text-slate-700";
  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3" data-testid="template-targets">
      <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Proposé d&apos;office pour</legend>
      <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <span className="text-xs text-slate-500">Étape du schéma</span>
        <select name="stage" defaultValue={stage ?? ""} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
          <option value="">D&apos;après le nom du modèle</option>
          {CYCLE.filter((st) => !channel || st.channel === channel).map((st) => (
            <option key={st.key} value={st.key}>
              {MAIL_STEP_LABELS[st.key as keyof typeof MAIL_STEP_LABELS] ?? st.label} (J+{st.day})
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="w-full text-xs text-slate-500">Tier de la boutique (rien de coché : tous)</span>
        {TIERS.map((t) => (
          <label key={t} className={box}>
            <input type="checkbox" name="tiers" value={t} defaultChecked={tiers.includes(t)} />
            {TIER_NAMES[t]} · {TIER_LABELS[t]}
          </label>
        ))}
      </div>
      <details className="flex flex-col gap-1" open={sectors.length > 0 || undefined}>
        <summary className="cursor-pointer text-xs text-slate-500">
          Secteur de la boutique (rien de coché : tous){sectors.length ? ` · ${sectors.join(", ")}` : ""}
        </summary>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {sectorList.map((s) => (
            <label key={s} className={box}>
              <input type="checkbox" name="sectors" value={s} defaultChecked={sectors.includes(s)} />
              {s}
            </label>
          ))}
        </div>
      </details>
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
