export type TemplateVars = { prenom: string; nom: string; entreprise: string };

export function fillTemplate(text: string, vars: TemplateVars) {
  return text
    .replaceAll("{{prenom}}", vars.prenom)
    .replaceAll("{{nom}}", vars.nom)
    .replaceAll("{{entreprise}}", vars.entreprise);
}
