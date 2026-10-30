import Link from "next/link";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { ClientPlanEditor, type PlanField } from "@/components/ClientPlanEditor";
import { TierPill } from "@/components/TierPill";
import { STAGE_INFO, clientCycle, friseOf, planOf, ymdOf, type cycleInputs } from "@/lib/clientCycle";
import { calendarEntryTypeLabels } from "@/lib/labels";
import { CHANNEL_ENTRY_TYPES } from "@/lib/outcomes";
import { NO_TIER_LABEL, TIERS, TIER_COLORS, TIER_LABELS, isTier, type Tier } from "@/lib/tierRules";
import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";

type Row = {
  c: {
    id: string;
    name: string;
    tier: string | null;
    status: PipelineStatus;
    clientPlan: unknown;
    contacts: { name: string; role: string | null }[];
    assignedTo: { displayName: string } | null;
  };
  next: { id: string; type: CalendarEntryType; date: Date } | null;
  overdue: boolean;
  due: boolean;
};
type Cycle = ReturnType<typeof clientCycle>;

const columnsOf = (tier: Tier | null) => ({ gridTemplateColumns: friseOf(tier).map((s) => `${s.width}fr`).join(" ") });
const dayMonth = (d: Date) => format(d, "dd/MM");

/** La frise d'un client : l'avancement jusqu'à sa position, les étapes séparées d'un trait, la date de fin de chaque étape dessous. */
function Frise({ cycle, tier, name }: { cycle: Cycle; tier: Tier | null; name: string }) {
  const fill = cycle.lateDays > 0 ? "bg-red-600" : tier ? TIER_COLORS[tier].split(" ")[0] : "bg-slate-500";
  return (
    <div className="px-2" data-testid="client-frise" data-position={cycle.position} data-stage={cycle.current}>
      <div className="relative py-1" role="img" aria-label={`${name} : ${cycle.label}`}>
        <div className="flex h-2 overflow-hidden rounded-full bg-slate-200">
          <div className={fill} style={{ width: `${cycle.position}%` }} />
        </div>
        {cycle.stages.slice(1).map((s) => (
          <span key={s.key} className="absolute top-1 h-2 w-0.5 -translate-x-1/2 bg-[var(--panel-edge)]" style={{ left: `${s.offset}%` }} />
        ))}
        <span className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${fill}`} style={{ left: `${cycle.position}%` }} />
      </div>
      <div className="grid text-[10px] tabular-nums text-slate-500" style={columnsOf(tier)}>
        {cycle.stages.map((s) => (
          <span key={s.key} className={`truncate text-right pr-0.5 ${s.state === "current" ? "font-semibold text-slate-800" : ""}`}>
            {s.date ? dayMonth(s.date) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function fieldsOf(cycle: Cycle, tier: Tier | null, demoEntryId: string | null, demoAt: Date | null): PlanField[] {
  const date = (name: string, label: string, value: Date): PlanField => ({ name, label, type: "date", value: ymdOf(value) });
  const fields: PlanField[] = [];
  if (demoEntryId && demoAt) {
    fields.push(date("demo_date", "Call de démo", demoAt), { name: "demo_time", label: "Heure", type: "time", value: format(demoAt, "HH:mm") });
  }
  fields.push(date("TESTING_start", "Début du test", cycle.dates.TESTING.start), date("TESTING_end", "Call de fin de test", cycle.dates.TESTING.end));
  if (tier !== "T1") {
    fields.push(
      date("PILOT_1_start", "Début du pilote 1", cycle.dates.PILOT_1.start),
      date("PILOT_1_end", "Fin du pilote 1", cycle.dates.PILOT_1.end),
      date("PILOT_2_start", "Début du pilote 2", cycle.dates.PILOT_2.start),
      date("PILOT_2_end", "Fin du pilote 2", cycle.dates.PILOT_2.end)
    );
  }
  return fields;
}

function ClientRow({ row, tier, data, canEdit }: { row: Row; tier: Tier | null; data: ReturnType<Awaited<ReturnType<typeof cycleInputs>>["get"]>; canEdit: boolean }) {
  const { c, next, overdue, due } = row;
  const plan = planOf(c.clientPlan);
  const cycle = clientCycle({ tier, status: c.status, plan, ...data });
  const channel = next ? (["CALL", "EMAIL", "LINKEDIN"] as const).find((ch) => (CHANNEL_ENTRY_TYPES[ch] as readonly string[]).includes(next.type)) : undefined;
  const end = cycle.dates.TESTING.end;
  return (
    <article className="flex flex-col gap-1.5 border-t border-black/5 py-3" data-company={c.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="min-w-0 text-sm">
          <Link href={`/companies/${c.id}`} className="font-semibold text-slate-900 hover:underline">
            {c.name}
          </Link>
          {c.contacts[0] && <span className="text-slate-500"> · {c.contacts[0].name}</span>}
          {c.assignedTo && <span className="text-slate-400"> · {c.assignedTo.displayName}</span>}
        </p>
        <p className={`text-xs font-semibold ${cycle.lateDays > 0 ? "text-red-600" : "text-slate-700"}`}>
          {cycle.label}
          {cycle.lateDays > 0 && ` · dépassé de ${cycle.lateDays} j`}
        </p>
      </div>
      <Frise cycle={cycle} tier={tier} name={c.name} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        {c.status === "TESTING" && (
          <span>{cycle.testCallConfirmed ? `Call de fin de test le ${format(end, "EEE d MMM", { locale: fr })}` : `Call de fin de test à dater (vers le ${format(end, "d MMM", { locale: fr })})`}</span>
        )}
        {next ? (
          <span className={overdue ? "font-semibold text-red-600" : due ? "font-semibold text-sky-700" : ""}>
            {overdue ? "En retard · " : due ? "Aujourd'hui · " : "Ensuite : "}
            {calendarEntryTypeLabels[next.type]} · {format(next.date, "EEE d MMM", { locale: fr })}
          </span>
        ) : (
          <span className="font-semibold text-amber-700">Aucune action prévue</span>
        )}
        {channel && due && (
          <Link href={`/suivre?canal=${channel}&focus=${next!.id}`} className="font-semibold text-slate-900 underline">
            Traiter maintenant
          </Link>
        )}
        {plan.note && <span className="italic">{plan.note}</span>}
      </div>
      {canEdit && c.status !== "DEPLOYMENT" && <ClientPlanEditor companyId={c.id} fields={fieldsOf(cycle, tier, data.demoEntryId, data.demoAt)} note={plan.note ?? ""} customized={Object.keys(plan).length > 0} />}
    </article>
  );
}

function TierSection({ tier, rows, data, canEdit, now }: { tier: Tier | null; rows: Row[]; data: Awaited<ReturnType<typeof cycleInputs>>; canEdit: boolean; now: Date }) {
  const active = rows.filter((r) => r.c.status !== "STANDBY");
  const standby = rows.filter((r) => r.c.status === "STANDBY");
  const position = (r: Row) => clientCycle({ tier, status: r.c.status, plan: planOf(r.c.clientPlan), ...data.get(r.c.id), now }).position;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-black/10 bg-white p-4 sm:p-5" data-testid={`tier-cycle-${tier ?? "none"}`}>
      <header className="flex flex-wrap items-center gap-2">
        {tier ? <TierPill tier={tier} /> : null}
        <h2 className="font-semibold text-slate-900">{tier ? TIER_LABELS[tier] : NO_TIER_LABEL}</h2>
        <span className="text-sm tabular-nums text-slate-500">{rows.length}</span>
      </header>
      <div className="grid px-2 text-[10px] leading-tight text-slate-500 sm:text-[11px]" style={columnsOf(tier)}>
        {friseOf(tier).map((s) => (
          <span key={s.key} className="min-w-0 pr-1">
            <span className="block truncate font-semibold text-slate-700">
              <span className="sm:hidden">{STAGE_INFO[s.key].short}</span>
              <span className="hidden sm:inline">{STAGE_INFO[s.key].label}</span>
            </span>
            <span className="hidden truncate sm:block">{STAGE_INFO[s.key].hint}</span>
          </span>
        ))}
      </div>
      {active.length === 0 && <p className="border-t border-black/5 pt-3 text-sm text-slate-400">Aucun client sur ce Tier.</p>}
      <div className="flex flex-col">
        {active
          .sort((a, b) => position(b) - position(a) || a.c.name.localeCompare(b.c.name, "fr"))
          .map((r) => (
            <ClientRow key={r.c.id} row={r} tier={tier} data={data.get(r.c.id)} canEdit={canEdit} />
          ))}
      </div>
      {standby.length > 0 && (
        <p className="border-t border-black/5 pt-3 text-xs text-slate-500">
          En veille (chaud) :{" "}
          {standby.map((r, i) => (
            <span key={r.c.id}>
              {i > 0 && " · "}
              <Link href={`/companies/${r.c.id}`} className="font-semibold text-slate-700 hover:underline">
                {r.c.name}
              </Link>
              {r.next && ` (réveil ${format(r.next.date, "d MMM", { locale: fr })})`}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** Clients : une frise par Tier, chaque client placé selon l'avancement réel de son étape. */
export function ClientCycleBoard({ rows, data, canEdit }: { rows: Row[]; data: Awaited<ReturnType<typeof cycleInputs>>; canEdit: boolean }) {
  const now = new Date();
  const tierOf = (r: Row) => (isTier(r.c.tier) ? r.c.tier : null);
  const noTier = rows.filter((r) => !tierOf(r));
  return (
    <div className="flex flex-col gap-4">
      {TIERS.map((t) => (
        <TierSection key={t} tier={t} rows={rows.filter((r) => tierOf(r) === t)} data={data} canEdit={canEdit} now={now} />
      ))}
      {noTier.length > 0 && <TierSection tier={null} rows={noTier} data={data} canEdit={canEdit} now={now} />}
    </div>
  );
}
