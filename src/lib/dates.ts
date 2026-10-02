import { addDays, format, startOfWeek } from "date-fns";

/**
 * Dates de l'interface : toujours celles d'AUJOURD'HUI dans le fuseau du navigateur. Le serveur, lui, est en UTC : une date calculée
 * côté serveur retarde d'un jour entre minuit et 2 h (heure de Paris), et une page laissée ouverte garde la date de son chargement.
 * À appeler dans un gestionnaire d'événement ou un effet (jamais pendant le rendu), au moment où la date sert.
 */
export const localDay = (offset = 0) => format(addDays(new Date(), offset), "yyyy-MM-dd");
export const localTime = () => format(new Date(), "HH:mm");

/** Jour ouvré à J+n (un samedi ou un dimanche passe au lundi) : pour les suites proposées par défaut (rappel demain, dans 3 jours…). */
export const localWorkday = (offset = 0) => {
  const d = addDays(new Date(), offset);
  if (d.getDay() === 6) return format(addDays(d, 2), "yyyy-MM-dd");
  if (d.getDay() === 0) return format(addDays(d, 1), "yyyy-MM-dd");
  return format(d, "yyyy-MM-dd");
};

/** Raccourcis de date : chacun est calculé au moment du clic. « La semaine prochaine » = lundi de la semaine prochaine. */
export const DATE_PRESETS: { key: string; label: string; day: () => string }[] = [
  { key: "today", label: "Aujourd'hui", day: () => localDay(0) },
  { key: "tomorrow", label: "Demain", day: () => localDay(1) },
  { key: "after", label: "Après-demain", day: () => localDay(2) },
  { key: "week", label: "La semaine prochaine", day: () => format(startOfWeek(addDays(new Date(), 7), { weekStartsOn: 1 }), "yyyy-MM-dd") },
];

/** Raccourcis d'heure pour une démo, un appel ou un rappel. */
export const TIME_PRESETS: { label: string; value: string }[] = [
  { label: "9 h", value: "09:00" },
  { label: "11 h", value: "11:00" },
  { label: "14 h", value: "14:00" },
  { label: "16 h", value: "16:00" },
  { label: "Fin de journée", value: "17:30" },
];
