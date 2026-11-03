/** Pilotage › Marché : libellés communs au serveur (lib/market) et à l'écran (MarketView). */

export const NO_SECTOR = "Sans secteur";
/** Valeur des filtres Tier et plateforme pour « non renseigné ». */
export const NO_VALUE = "none";

export const PERIODS = [
  { key: "7j", label: "7 jours" },
  { key: "30j", label: "30 jours" },
  { key: "mois", label: "Ce mois" },
  { key: "mois-1", label: "Mois dernier" },
  { key: "90j", label: "3 mois" },
  { key: "annee", label: "Cette année" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];
export const isPeriod = (v: unknown): v is PeriodKey => PERIODS.some((p) => p.key === v);

/** Avancement d'une fiche, du réservoir jamais contacté au client ; « Perdue » à part. */
export const STAGES = [
  { key: "UNTOUCHED", label: "Jamais contactée" },
  { key: "PROSPECTING", label: "En prospection" },
  { key: "INTERESTED", label: "Intéressée" },
  { key: "DEMO", label: "Démo" },
  { key: "TRIAL", label: "Essai ou pilote" },
  { key: "CLIENT", label: "Client" },
  { key: "LOST", label: "Perdue" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];

export const CHANNELS = [
  { key: "CALL", label: "Appels" },
  { key: "EMAIL", label: "Mails" },
  { key: "LINKEDIN", label: "LinkedIn" },
  { key: "WHATSAPP", label: "WhatsApp" },
] as const;
export type ChannelKey = (typeof CHANNELS)[number]["key"];
