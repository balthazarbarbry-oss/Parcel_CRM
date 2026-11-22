import { addDays, format, isWeekend, startOfWeek } from "date-fns";

/**
 * Dates de l'interface : toujours celles d'AUJOURD'HUI dans le fuseau du navigateur. Le serveur, lui, est en UTC : une date calculée
 * côté serveur retarde d'un jour entre minuit et 2 h (heure de Paris), et une page laissée ouverte garde la date de son chargement.
 * À appeler dans un gestionnaire d'événement ou un effet (jamais pendant le rendu), au moment où la date sert.
 */
export const localDay = (offset = 0) => format(addDays(new Date(), offset), "yyyy-MM-dd");
export const localTime = () => format(new Date(), "HH:mm");

/** Dimanche de Pâques (algorithme grégorien de Meeus/Jones/Butcher). */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}

/**
 * Fermetures de toute l'équipe : comptées comme des jours fériés, les cycles de prospection s'y arrêtent et reprennent au retour.
 * ponytail: dates en dur, une ligne par fermeture ; un réglage dans Gestion si elles deviennent fréquentes.
 */
const CLOSURES: [from: string, to: string, name: string][] = [["2026-12-21", "2027-01-01", "Vacances de Noël"]];

const holidayCache = new Map<number, Map<string, string>>();
/** Jours fériés en France (métropole), lundi de Pentecôte compris, et fermetures de l'équipe : date (AAAA-MM-JJ) → nom. */
export function holidays(year: number): Map<string, string> {
  let map = holidayCache.get(year);
  if (!map) {
    const e = easter(year);
    const fixed: [string, string][] = [
      ["01-01", "Jour de l'an"], ["05-01", "Fête du travail"], ["05-08", "Victoire 1945"], ["07-14", "Fête nationale"],
      ["08-15", "Assomption"], ["11-01", "Toussaint"], ["11-11", "Armistice"], ["12-25", "Noël"],
    ];
    const mobile: [number, string][] = [[1, "Lundi de Pâques"], [39, "Ascension"], [50, "Lundi de Pentecôte"]];
    map = new Map([...fixed.map(([md, name]) => [`${year}-${md}`, name] as const), ...mobile.map(([n, name]) => [format(addDays(e, n), "yyyy-MM-dd"), name] as const)]);
    for (const [from, to, name] of CLOSURES)
      for (let d = new Date(`${from}T12:00`); format(d, "yyyy-MM-dd") <= to; d = addDays(d, 1)) {
        const k = format(d, "yyyy-MM-dd");
        if (d.getFullYear() === year && !map.has(k)) map.set(k, name);
      }
    holidayCache.set(year, map);
  }
  return map;
}
export const holidayName = (d: Date) => holidays(d.getFullYear()).get(format(d, "yyyy-MM-dd")) ?? null;
export const isHoliday = (d: Date) => holidayName(d) !== null;
/** Jour sans prospection ni tâches : samedi, dimanche ou jour férié. */
export const isOffDay = (d: Date) => isWeekend(d) || isHoliday(d);

/** Une date tombant un jour off passe au premier jour ouvré suivant, même heure. */
export function workday(d: Date) {
  const r = new Date(d);
  while (isOffDay(r)) r.setDate(r.getDate() + 1);
  return r;
}

/** J+n en jours ouvrés (week-ends et jours fériés ne comptent pas). */
export function addWorkdays(d: Date, n: number) {
  const r = new Date(d);
  for (let left = n; left > 0; ) {
    r.setDate(r.getDate() + 1);
    if (!isOffDay(r)) left--;
  }
  return r;
}

/** Nombre de jours ouvrés entre deux dates (de « from » exclu à « to » inclus). */
export function workdaysBetween(from: Date, to: Date) {
  let n = 0;
  for (const r = new Date(from); r < to; ) {
    r.setDate(r.getDate() + 1);
    if (r <= to && !isOffDay(r)) n++;
  }
  return n;
}

/** J+n en jours ouvrés, comme le serveur (le week-end ne compte pas) : pour les suites proposées par défaut (rappel demain, dans 3 jours…). */
export const localWorkday = (offset = 0) => format(workday(addWorkdays(new Date(), offset)), "yyyy-MM-dd");

/** Raccourcis de date : chacun est calculé au moment du clic. « La semaine prochaine » = lundi de la semaine prochaine. */
export const DATE_PRESETS: { key: string; label: string; day: () => string }[] = [
  { key: "today", label: "Aujourd'hui", day: () => localDay(0) },
  // Week-end off : « Demain » un vendredi = lundi.
  { key: "tomorrow", label: "Demain", day: () => localWorkday(1) },
  { key: "after", label: "Après-demain", day: () => localWorkday(2) },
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

// Vérification : node src/lib/dates.ts
if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("dates.ts")) {
  const h = holidays(2026);
  for (const d of ["2026-04-06", "2026-05-14", "2026-05-25", "2026-11-11", "2026-07-14"]) if (!h.has(d)) throw new Error(`jour férié manquant : ${d}`);
  if (h.has("2026-04-05") || h.size !== 11) throw new Error("jours fériés 2026 incorrects");
  const ymd = (d: Date) => format(d, "yyyy-MM-dd");
  if (ymd(addWorkdays(new Date(2026, 4, 13, 9), 1)) !== "2026-05-15") throw new Error("Ascension non sautée");
  if (ymd(workday(new Date(2026, 4, 23, 9))) !== "2026-05-26") throw new Error("week-end + lundi de Pentecôte non sautés");
  if (ymd(addWorkdays(new Date(2026, 9, 2, 9), 2)) !== "2026-10-06") throw new Error("J+2 un vendredi");
  if (workdaysBetween(new Date(2026, 9, 2), new Date(2026, 9, 5)) !== 1) throw new Error("jours ouvrés entre vendredi et lundi");
  console.log("dates OK");
}
