"use client";

type Person = { id: string; name: string; color?: string };

/**
 * « Pour » (le responsable, une seule personne) et « Avec aussi » (autant de personnes que voulu) : la tâche apparaît dans l'agenda et la journée
 * de chacun, et bloque leur temps de prospection pendant le rendez-vous.
 */
export function PeoplePicker({
  people,
  owner,
  onOwner,
  others,
  onOthers,
}: {
  people: Person[];
  owner: string;
  onOwner: (id: string) => void;
  others: string[];
  onOthers: (ids: string[]) => void;
}) {
  if (people.length < 2) return null;
  const chip = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-3 text-xs font-semibold ring-1 ${on ? "bg-brand text-on-brand ring-slate-900" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`;
  const dot = (p: Person) => (
    <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] text-white ${p.color ?? "bg-slate-400"}`}>{p.name.charAt(0).toUpperCase()}</span>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-500">Pour (responsable)</span>
        <div className="flex flex-wrap gap-1.5">
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onOwner(p.id);
                onOthers(others.filter((o) => o !== p.id));
              }}
              className={chip(owner === p.id)}
            >
              {dot(p)}
              {p.name}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-500">Avec aussi (facultatif)</span>
        <div className="flex flex-wrap gap-1.5">
          {people
            .filter((p) => p.id !== owner)
            .map((p) => {
              const on = others.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onOthers(on ? others.filter((o) => o !== p.id) : [...others, p.id])}
                  className={chip(on)}
                >
                  {dot(p)}
                  {on ? "✓ " : "+ "}
                  {p.name}
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
}
