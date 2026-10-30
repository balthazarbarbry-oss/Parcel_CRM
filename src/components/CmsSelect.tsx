"use client";

import { updateCompanyCms, updateCompanySector, updateCompanySource } from "@/app/actions";
import { companyCmsLabels, companyCmsOrder, leadSourceLabels, leadSourceOrder } from "@/lib/labels";
import type { CompanyCms, LeadSource } from "@/generated/prisma";
import { PillSelect } from "@/components/PillSelect";

/** CMS e-commerce : une information, pas un statut, donc en gris neutre. */
export function CmsSelect({ companyId, cms, compact = false, mono = false }: { companyId: string; cms: CompanyCms | null; compact?: boolean; mono?: boolean }) {
  return (
    <PillSelect
      label="CMS"
      value={cms}
      options={companyCmsOrder.map((c) => ({ value: c, label: companyCmsLabels[c] }))}
      save={(next) => updateCompanyCms(companyId, next)}
      title="CMS e-commerce utilisé"
      compact={compact}
      mono={mono}
    />
  );
}

/** Secteur de la fiche, choisi d'un clic (fiches restées sans secteur : à classer à la main). */
export function SectorSelect({ companyId, sector, sectors }: { companyId: string; sector: string | null; sectors: string[] }) {
  return (
    <PillSelect
      label="Secteur"
      value={sector && sectors.includes(sector) ? sector : null}
      options={sectors.map((s) => ({ value: s, label: s }))}
      save={(next) => updateCompanySector(companyId, next)}
      title="Secteur de l'entreprise"
      compact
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
