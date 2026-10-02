"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { updateCalendarEntryStatus, markNoResponse, createGoogleMeetInvite } from "@/app/actions";
import { fillTemplate, fillTemplateNodes } from "@/lib/templateVars";
import { canFollowUp } from "@/lib/followUps";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { CallOutcomeButtons } from "@/components/CallOutcomeButtons";
import { CopyButton } from "@/components/CopyButton";
import { CompanyFacts, type CompanyFactsData } from "@/components/ProspectInfo";
import { cleanHref, formatPhone, shortUrl } from "@/lib/format";
import type { CalendarEntryType } from "@/generated/prisma";

type EntryData = {
  id: string;
  companyId: string;
  companyName: string;
  companyLinkedin: string | null;
  companyWebsite: string | null;
  companySector: string | null;
  companyCity: string | null;
  companyScore: number | null;
  companySize: string | null;
  companyRevenue: number | null;
  companyNotes: string | null;
  companyProductCount: number | null;
  companyAvgPrice: number | null;
  companyMonthlyVisits: number | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  followUpNumber: number;
  type: CalendarEntryType;
  notes: string | null;
};

type TemplateData = { id: string; name: string; subject: string; body: string };

const iconBtn =
  "h-7 w-7 rounded flex items-center justify-center text-sm font-bold text-white transition-colors shrink-0 disabled:opacity-40";

function pickDefault(templates: TemplateData[], pattern: RegExp) {
  return templates.find((t) => pattern.test(t.name))?.id ?? templates[0]?.id ?? "";
}

export type CompanyInfoData = CompanyFactsData;

export function CompanyInfo({ entry }: { entry: CompanyInfoData }) {
  return <CompanyFacts data={entry} />;
}

export { CopyButton };

/** Bouton qui crée une invitation Google Calendar avec visio Google Meet et invite le prospect par email s'il est connu. */
export function GoogleMeetButton({ companyName, attendeeEmail }: { companyName: string; attendeeEmail?: string | null }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ meetLink: string; invited: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function create() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createGoogleMeetInvite(companyName, attendeeEmail ?? null);
        setResult(r);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Échec de la création");
      }
    });
  }

  if (result) {
    return (
      <div className="flex flex-col gap-0.5 text-xs">
        <a
          href={result.meetLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 text-white text-sm font-semibold px-3 py-2 hover:bg-violet-700 transition-colors self-start"
        >
          🎥 Ouvrir Google Meet →
        </a>
        <span className="text-slate-500">
          {result.invited ? `Invitation envoyée à ${attendeeEmail}.` : "Aucun email connu : partage ce lien toi-même."}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={create}
        className="inline-flex items-center gap-2 rounded-lg border-2 border-violet-300 text-violet-700 text-sm font-semibold px-3 py-2 hover:bg-violet-50 transition-colors disabled:opacity-60 self-start"
      >
        🎥 {pending ? "Création…" : "Créer une invitation Meet"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}

function Wave({
  title,
  waveEntries,
  templates,
  templateId,
  onTemplateChange,
  type,
  gmailAccountEmail,
  done,
  pending,
  onGreen,
  onRed,
}: {
  title: string;
  waveEntries: EntryData[];
  templates: TemplateData[];
  templateId: string;
  onTemplateChange: (id: string) => void;
  type: "mail" | "linkedin" | "call";
  gmailAccountEmail: string | null;
  done: Set<string>;
  pending: boolean;
  onGreen: (id: string) => void;
  onRed: (id: string) => void;
}) {
  if (waveEntries.length === 0) return null;
  const template = templates.find((t) => t.id === templateId);
  const remaining = waveEntries.filter((e) => !done.has(e.id)).length;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {title} <span className="text-slate-400 font-normal text-sm">· {remaining}/{waveEntries.length}</span>
        </h2>
        {templates.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-slate-600">Modèle</span>
            <select
              className="border border-slate-300 rounded-md px-3 py-1.5 text-sm"
              value={templateId}
              onChange={(e) => onTemplateChange(e.target.value)}
            >
              <option value="">— Aucun —</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <ul className="flex flex-col gap-3">
        {waveEntries.map((entry) => {
          const isDone = done.has(entry.id);
          const vars = {
            prenom: entry.contactName?.split(" ")[0] ?? "",
            nom: entry.contactName ?? "",
            entreprise: entry.companyName,
          };
          const subject = template ? fillTemplate(template.subject, vars) : "";
          const body = template ? fillTemplate(template.body, vars) : "";
          const showFollowUp = canFollowUp(entry.type, entry.followUpNumber);

          return (
            <li
              key={entry.id}
              className={`rounded-lg border p-4 text-sm flex flex-col gap-2 transition-opacity ${
                isDone ? "border-slate-100 bg-slate-50 opacity-50" : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <Link href={`/companies/${entry.companyId}`} className="font-medium hover:underline">
                    {entry.companyName}
                  </Link>
                  {entry.contactName && <span className="text-slate-500"> — {entry.contactName}</span>}
                  {entry.followUpNumber > 0 && (
                    <span className="ml-2 inline-block align-middle">
                      <FollowUpBadge n={entry.followUpNumber} />
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {isDone ? null : type === "call" ? (
                    <CallOutcomeButtons entryId={entry.id} />
                  ) : showFollowUp ? (
                    <>
                      <button
                        type="button"
                        disabled={isDone || pending}
                        onClick={() => onGreen(entry.id)}
                        title="Répondu"
                        aria-label="Répondu"
                        className={`${iconBtn} bg-emerald-500 hover:bg-emerald-600`}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        disabled={isDone || pending}
                        onClick={() => onRed(entry.id)}
                        title="Sans réponse"
                        aria-label="Sans réponse"
                        className={`${iconBtn} bg-red-500 hover:bg-red-600`}
                      >
                        ✕
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isDone || pending}
                      onClick={() => onGreen(entry.id)}
                      title="Fait"
                      aria-label="Fait"
                      className={`${iconBtn} bg-emerald-500 hover:bg-emerald-600`}
                    >
                      ✓
                    </button>
                  )}
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col gap-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                      {type === "call" ? "Contact" : type === "mail" ? "Destinataire" : "Profil LinkedIn"}
                    </span>

                    {type === "mail" && (
                      entry.contactEmail ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <a className="font-semibold text-blue-800 hover:underline break-all" href={`mailto:${entry.contactEmail}`}>
                            {entry.contactEmail}
                          </a>
                          <CopyButton value={entry.contactEmail} />
                        </div>
                      ) : (
                        <span className="text-red-600 font-medium">Aucun email connu</span>
                      )
                    )}

                    {type === "linkedin" && (
                      entry.companyLinkedin ? (
                        <a
                          className="font-semibold text-blue-800 hover:underline break-all"
                          href={cleanHref(entry.companyLinkedin)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {shortUrl(entry.companyLinkedin)}
                        </a>
                      ) : (
                        <span className="text-red-600 font-medium">Non renseigné</span>
                      )
                    )}

                    {type === "call" && (
                      <>
                        {entry.contactPhone ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <a href={`tel:${entry.contactPhone.replace(/\s/g, "")}`} className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 hover:underline">
                              {formatPhone(entry.contactPhone)}
                            </a>
                            <CopyButton value={entry.contactPhone} />
                          </div>
                        ) : (
                          <span className="text-red-600 font-medium">Non renseigné</span>
                        )}
                        <GoogleMeetButton companyName={entry.companyName} attendeeEmail={entry.contactEmail} />
                      </>
                    )}
                  </div>

                  <CompanyInfo entry={entry} />

                </div>

                <div className="flex flex-col gap-3">
                  {template && type === "mail" && (
                    <p className="text-sm text-slate-600">Objet : <span className="text-slate-800 font-medium">{subject}</span></p>
                  )}
                  {template && (
                    <div
                      className={`rounded-lg border-2 p-3 flex-1 ${
                        type === "call" ? "border-violet-200 bg-violet-50" : "border-slate-200 bg-slate-50"
                      }`}
                    >
                      <p
                        className={`text-[11px] font-bold uppercase tracking-wide mb-1.5 ${
                          type === "call" ? "text-violet-700" : "text-slate-400"
                        }`}
                      >
                        {type === "call" ? "Pitch" : "Script"}
                      </p>
                      <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{fillTemplateNodes(template.body, vars)}</p>
                    </div>
                  )}
                  {template && type === "mail" && (
                    <div className="flex items-center gap-3 flex-wrap">
                      {entry.contactEmail && (
                        <a
                          href={`mailto:${entry.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                          className="text-blue-800 hover:underline text-sm"
                        >
                          Ouvrir dans mon client mail →
                        </a>
                      )}
                      {entry.contactEmail && (
                        <a
                          href={gmailComposeUrl({ to: entry.contactEmail, subject, body, authuser: gmailAccountEmail })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm rounded-lg bg-blue-950 text-white shadow-sm px-3 py-1.5 hover:bg-blue-900"
                        >
                          Ouvrir dans Gmail →
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {entry.notes && <p className="text-xs text-slate-500">{entry.notes}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SessionRunner({
  type,
  entries,
  templates,
  gmailAccountEmail = null,
}: {
  type: "mail" | "linkedin" | "call";
  entries: EntryData[];
  templates: TemplateData[];
  gmailAccountEmail?: string | null;
}) {
  const [firstTemplateId, setFirstTemplateId] = useState(() => pickDefault(templates, /premier|contact/i));
  const [followUpTemplateId, setFollowUpTemplateId] = useState(() => pickDefault(templates, /relance/i));
  const [done, setDone] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  if (entries.length === 0) {
    return <p className="text-sm text-slate-500">Rien à faire dans cette session.</p>;
  }

  const firstWave = entries.filter((e) => e.followUpNumber === 0);
  const followUpWave = entries
    .filter((e) => e.followUpNumber > 0)
    .sort((a, b) => a.followUpNumber - b.followUpNumber);

  function markGreen(id: string) {
    startTransition(async () => {
      await updateCalendarEntryStatus(id, "DONE");
      setDone((d) => new Set(d).add(id));
    });
  }

  function markRed(id: string) {
    startTransition(async () => {
      await markNoResponse(id);
      setDone((d) => new Set(d).add(id));
    });
  }

  const waveProps = {
    templates,
    type,
    gmailAccountEmail,
    done,
    pending,
    onGreen: markGreen,
    onRed: markRed,
  };

  return (
    <div className="flex flex-col gap-8">
      <Wave title="Premier contact" waveEntries={firstWave} templateId={firstTemplateId} onTemplateChange={setFirstTemplateId} {...waveProps} />
      <Wave title="Relances" waveEntries={followUpWave} templateId={followUpTemplateId} onTemplateChange={setFollowUpTemplateId} {...waveProps} />
    </div>
  );
}
