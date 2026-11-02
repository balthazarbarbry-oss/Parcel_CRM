"use client";

import { useState } from "react";
import { TemplateEditDialog } from "@/components/TemplateEditDialog";
import type { TemplateVars } from "@/lib/templateVars";

/** « Modifier » un modèle depuis Gestion (même éditeur que dans le cockpit et la fiche). */
export function TemplateEditButton({ template, channel, previewVars }: { template: { id: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; sectors?: string[]; tiers?: string[]; stage?: string | null }; channel: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP"; previewVars?: TemplateVars }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-blue-800 text-xs hover:underline">
        Modifier
      </button>
      {open && <TemplateEditDialog template={template} channel={channel} previewVars={previewVars} onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />}
    </>
  );
}
