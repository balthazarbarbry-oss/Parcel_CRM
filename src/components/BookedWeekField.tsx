/**
 * Semaine où la démo a été décrochée (pas forcément celle où on la note) : elle compte dans les démos de cette semaine-là
 * (Ma journée, Semaine). Champ « bookedWeek » : « this » (par défaut) ou « last ».
 */
export function BookedWeekField() {
  return (
    <div role="radiogroup" aria-label="Démo décrochée" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="booked-week">
      <span className="font-medium text-slate-700">Démo décrochée</span>
      <label className="flex items-center gap-1.5">
        <input type="radio" name="bookedWeek" value="this" defaultChecked /> cette semaine
      </label>
      <label className="flex items-center gap-1.5">
        <input type="radio" name="bookedWeek" value="last" /> la semaine dernière
      </label>
    </div>
  );
}
