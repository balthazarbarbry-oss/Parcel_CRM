"use client";

import { useState } from "react";
import { TemplateEditDialog } from "@/components/TemplateEditDialog";

/** « Modifier » un modèle depuis Gestion (même éditeur que dans le cockpit et la fiche). */
export function TemplateEditButton({ template, channel }: { template: { id: string; name: string; subject: string; body: string }; channel: "CALL" | "EMAIL" | "LINKEDIN" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-blue-800 text-xs hover:underline">
        Modifier
      </button>
      {open && <TemplateEditDialog template={template} channel={channel} onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />}
    </>
  );
}
