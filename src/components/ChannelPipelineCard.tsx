import Link from "next/link";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { CHANNEL_TITLE, type ChannelBlock, type ChannelPipelineResult, type ChannelTone } from "@/lib/channelPipeline";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { CycleTaskForm } from "@/components/CycleTaskForm";
import { CYCLE, MEETING_LABEL, stageIndex } from "@/lib/salesCycle";

const TONE: Record<ChannelTone, { card: string; chip: string }> = {
  blue: { card: "border-blue-200 bg-blue-50/60", chip: "bg-blue-100 text-blue-900" },
  green: { card: "border-emerald-200 bg-emerald-50/60", chip: "bg-emerald-100 text-emerald-900" },
  amber: { card: "border-amber-200 bg-amber-50/60", chip: "bg-amber-100 text-amber-900" },
  red: { card: "border-red-200 bg-red-50/60", chip: "bg-red-100 text-red-900" },
  slate: { card: "border-slate-200 bg-slate-50", chip: "bg-slate-200 text-slate-700" },
};
const ICON = { EMAIL: MailIcon, LINKEDIN: LinkedinIcon, CALL: PhoneIcon, WHATSAPP: WhatsappIcon } as const;
const day = (d: Date) => format(d, "EEE d MMM", { locale: fr });

function Block({ b }: { b: ChannelBlock }) {
  const Icon = ICON[b.channel];
  const tone = TONE[b.tone];
  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-3 ${tone.card}`} data-channel={b.channel} data-state={b.state}>
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" />
        <span className="font-semibold text-slate-900">{CHANNEL_TITLE[b.channel]}</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone.chip}`}>{b.state}</span>
      </div>
      {b.why && (
        <p className="text-xs text-slate-700">
          {b.why}
          {b.channel === "EMAIL" && b.tone === "red" && (
            <>
              {" "}
              <Link href="/tri?mode=contacts" className="font-semibold underline">Ouvrir Tri</Link>
            </>
          )}
        </p>
      )}
      <p className="text-xs text-slate-600">
        {b.attempts === 0 ? "Aucune tentative" : `${b.attempts} tentative${b.attempts > 1 ? "s" : ""}`}
        {b.last && ` · dernière le ${format(b.last.at, "dd/MM/yyyy")}${b.last.result ? ` (${b.last.result})` : ""}`}
      </p>
      {b.next && (
        <p className="text-xs font-medium text-slate-900">
          Prochain : {b.next.label}
          {b.next.who ? ` — ${b.next.who}` : ""} · <span className="capitalize">{day(b.next.at)}</span>
        </p>
      )}
      {b.auto.length > 0 && (
        <div className="text-xs text-slate-600">
          <p className="font-semibold text-slate-700">Ensuite, automatiquement</p>
          <ul className="mt-0.5 list-disc pl-4">
            {b.auto.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/** Étape du cycle de vente de la fiche (frise), pause éventuelle, et « Tâche datée » liée à une étape. */
function CycleStrip({ cycle, companyId }: { cycle: NonNullable<ChannelPipelineResult["cycle"]>; companyId: string }) {
  const current = cycle.stage ? stageIndex(cycle.stage) : -1;
  return (
    <div className="mb-3 flex flex-col gap-2 border-b border-slate-100 pb-3" data-testid="cycle-strip" data-stage={cycle.stage ?? ""}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
        <span className="mr-1 uppercase tracking-wide text-slate-500">Cycle de vente</span>
        {[...CYCLE.map((s) => s.label), MEETING_LABEL].map((label, i) => (
          <span
            key={label}
            aria-current={i === current ? "step" : undefined}
            className={`rounded-full px-2.5 py-1 ${i === current ? "bg-blue-950 text-white" : i < current ? "bg-slate-200 text-slate-700" : "bg-slate-50 text-slate-500 ring-1 ring-inset ring-slate-200"}`}
          >
            {label}
          </span>
        ))}
      </div>
      <p className="text-xs text-slate-600">
        {cycle.snoozedUntil
          ? `En pause (pas intéressé ou fin de cycle) : cachée des listes jusqu'au ${day(cycle.snoozedUntil)}, puis de retour en Cold call`
          : cycle.at
            ? `Prochaine étape le ${day(cycle.at)}`
            : "Pas encore prospectée : elle attend dans les Listes de son secteur."}
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-semibold text-slate-700">Tâche datée (remplace l&apos;étape prévue)</p>
        <CycleTaskForm companyId={companyId} initialStage={cycle.stage ?? "COLD_CALL"} />
      </div>
    </div>
  );
}

/** État des lieux de la prospection de la fiche : étape du cycle, puis canal par canal ce qui est fait, la prochaine tâche, et ce que le CRM fera tout seul. */
export function ChannelPipelineCard({ pipeline, companyId }: { pipeline: ChannelPipelineResult; companyId: string }) {
  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3" data-testid="channel-pipeline">
      {pipeline.cycle && <CycleStrip cycle={pipeline.cycle} companyId={companyId} />}
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Pipeline par canal</p>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {pipeline.channels.map((b) => (
          <Block key={b.channel} b={b} />
        ))}
      </ul>
      {pipeline.notes.length > 0 && (
        <ul className="mt-2 list-disc pl-4 text-xs text-slate-500">
          {pipeline.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
