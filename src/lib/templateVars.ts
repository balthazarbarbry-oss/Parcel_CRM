import { createElement, type ReactNode } from "react";

export type TemplateVars = { prenom: string; nom: string; entreprise: string };

export function fillTemplate(text: string, vars: TemplateVars) {
  return text
    .replaceAll("{{prenom}}", vars.prenom)
    .replaceAll("{{nom}}", vars.nom)
    .replaceAll("{{entreprise}}", vars.entreprise);
}

const VAR_PATTERN = /(\{\{(?:prenom|nom|entreprise)\}\})/g;
const VAR_KEYS: Record<string, keyof TemplateVars> = {
  "{{prenom}}": "prenom",
  "{{nom}}": "nom",
  "{{entreprise}}": "entreprise",
};

/** Comme fillTemplate, mais renvoie des noeuds React avec les valeurs substituées mises en valeur. */
export function fillTemplateNodes(text: string, vars: TemplateVars): ReactNode[] {
  return text.split(VAR_PATTERN).map((part, i) => {
    const key = VAR_KEYS[part];
    if (!key) return part;
    return createElement("span", { key: i, className: "text-blue-700 font-semibold" }, vars[key]);
  });
}
