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

/** Étape du cycle de vente de la fiche (frise), pause éventuelle, et « Tâche datée » liée à une étape (repliée). */
export function CycleStrip({ cycle, companyId }: { cycle: NonNullable<ChannelPipelineResult["cycle"]>; companyId: string }) {
  const current = cycle.stage ? stageIndex(cycle.stage) : -1;
  const steps = [...CYCLE.map((s) => s.label), MEETING_LABEL];
  return (
    <div className="flex flex-col gap-2" data-testid="cycle-strip" data-stage={cycle.stage ?? ""}>
      {/* Barre de progression du cycle : étapes faites, étape en cours, étapes à venir. */}
      <ol aria-label="Cycle de vente" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((label, i) => (
          <li key={label} aria-current={i === current ? "step" : undefined} className="flex min-w-0 flex-col gap-1">
            <span className={`h-1.5 rounded-full ${i < current ? "bg-blue-300" : i === current ? "bg-blue-700" : "bg-slate-200"}`} />
            <span className={`truncate text-xs ${i === current ? "font-semibold text-slate-900" : "text-slate-500"}`}>{label}</span>
          </li>
        ))}
      </ol>
      {(cycle.snoozedUntil || !cycle.at) && (
        <p className="text-xs text-slate-600">
          {cycle.snoozedUntil
            ? `En pause (pas intéressé ou fin de cycle) : cachée des listes jusqu'au ${day(cycle.snoozedUntil)}, puis de retour en Cold call`
            : "Pas encore prospectée : elle attend dans les Listes de son secteur."}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-xs font-semibold text-blue-900 hover:underline">Tâche datée (remplace l&apos;étape prévue)</summary>
        <div className="mt-2">
          <CycleTaskForm companyId={companyId} initialStage={cycle.stage ?? "COLD_CALL"} />
        </div>
      </details>
    </div>
  );
}

/** Détail de la prospection canal par canal (fait, prochaine tâche, ce que le CRM fera tout seul) : replié, pour ne pas encombrer la fiche. */
export function ChannelPipelineCard({ pipeline }: { pipeline: ChannelPipelineResult }) {
  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-3" data-testid="channel-pipeline">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700 hover:text-slate-900">Détail par canal (mail, appel, LinkedIn, WhatsApp)</summary>
      <ul className="mt-3 grid gap-3">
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
    </details>
  );
}
