"use client";

import { useEffect } from "react";

/**
 * Formulaires de modification rangés dans un panneau dépliable (« Modifier » un contact, « + Ajouter un contact », « + Planifier une action »…) :
 * à l'enregistrement, le panneau se referme, sur la fiche comme ailleurs. Un panneau marqué data-keep-open reste ouvert.
 * Le formulaire est lu par React avant la fermeture : rien n'est perdu.
 */
export function CloseOnSave() {
  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const details = (e.target as HTMLElement).closest("details");
      if (!details || details.hasAttribute("data-keep-open")) return;
      setTimeout(() => {
        details.open = false;
      }, 0);
    };
    document.addEventListener("submit", onSubmit);
    return () => document.removeEventListener("submit", onSubmit);
  }, []);
  return null;
}
