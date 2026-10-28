/** Liens Pappers et libellés des champs remplis depuis l'annuaire (Tri › À contacter, fiche › Informations). */
export const FILLED_LABELS: Record<string, string> = { siren: "SIREN", legalName: "raison sociale", naf: "NAF", sector: "secteur", size: "effectif", address: "adresse", city: "ville", revenue: "CA", netIncome: "résultat net" };
export const pappersSearch = (q: string) => `https://www.pappers.fr/recherche?q=${encodeURIComponent(q)}`;
export const pappersPage = (siren: string) => `https://www.pappers.fr/entreprise/${siren.replace(/\s/g, "")}`;
