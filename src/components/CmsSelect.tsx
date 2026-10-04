"use client";

import { updateCompanyCms, updateCompanySource } from "@/app/actions";
import { companyCmsLabels, companyCmsOrder, leadSourceLabels, leadSourceOrder } from "@/lib/labels";
import type { CompanyCms, LeadSource } from "@/generated/prisma";
import { PillSelect } from "@/components/PillSelect";

/** CMS e-commerce : une information, pas un statut, donc en gris neutre. */
export function CmsSelect({ companyId, cms, compact = false }: { companyId: string; cms: CompanyCms | null; compact?: boolean }) {
  return (
    <PillSelect
      label="CMS"
      value={cms}
      options={companyCmsOrder.map((c) => ({ value: c, label: companyCmsLabels[c] }))}
      save={(next) => updateCompanyCms(companyId, next)}
      title="CMS e-commerce utilisé"
      compact={compact}
    />
  );
}

/** D'où vient l'entreprise (import, LinkedIn, site, recommandation…). */
export function SourceSelect({ companyId, source }: { companyId: string; source: LeadSource | null }) {
  return (
    <PillSelect
      label="Source"
      value={source}
      options={leadSourceOrder.map((s) => ({ value: s, label: leadSourceLabels[s] }))}
      save={(next) => updateCompanySource(companyId, next)}
      title="D'où vient ce prospect"
    />
  );
}
