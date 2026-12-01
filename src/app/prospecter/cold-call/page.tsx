import Link from "next/link";
import { currentUser } from "@/lib/currentUser";
import { prisma } from "@/lib/prisma";
import { Play } from "lucide-react";
import { ColdCallLauncher, ColdCallOutcome, LastColdCallAction } from "@/components/ColdCallLauncher";
import { coldCallNumbers, phoneKey } from "@/lib/coldCall";
import { callStatsToday } from "@/lib/prospectQueue";
import { CallStatsBar } from "@/components/CallStatsBar";
import { phonesOf } from "@/lib/contactPlan";
import { activityFeed } from "@/lib/activityFeed";
import { getGoogleAccount, isGoogleConfigured } from "@/lib/google";
import { cleanHref, formatPhone, shortUrl } from "@/lib/format";
import { btn, card, pageTitle } from "@/lib/ui";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { TierPill } from "@/components/TierPill";
import { PhoneIcon } from "@/components/ChannelIcons";

export const metadata = { title: "Séance de cold call" };

// Résultat d'appel noté depuis la séance, puis la page recalculée (tous les numéros de l'équipe) : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

const sectorRow = "flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-sm font-semibold text-slate-800 hover:bg-slate-50";

/**
 * Prospecter › Séance de cold call : on choisit un secteur, puis les numéros de toute l'équipe (fiches jamais passées en call de démo) arrivent
 * un par un, au hasard, jamais deux fois dans la journée.
 * Chaque numéro : la fiche, le contact, l'historique (avec qui a fait quoi) et les résultats d'appel (même automatisation que la fiche).
 * « Lancer la session » et « Client suivant » (ou la flèche →) tirent un numéro et affichent la fiche ; l'appel se lance avec le bouton du numéro.
 */
export default async function ColdCallPage({ searchParams }: { searchParams: Promise<{ secteur?: string; contact?: string; num?: string; fin?: string; reste?: string }> }) {
  // Pas de redirect() ici : le loading.tsx de Prospecter couvre cette page (la connexion est vérifiée en amont).
  const me = await currentUser();
  if (!me) return null;
  const sp = await searchParams;
  const all = sp.secteur === "tous";
  const sector = all ? "" : (sp.secteur ?? null);
  // Pendant la séance (un numéro tiré), pas de relecture de tous les numéros : le tirage a déjà compté ceux qui restent (`reste`).
  const inSession = sector !== null && !!sp.contact;
  const [numbers, calls] = await Promise.all([inSession ? null : coldCallNumbers(me.uid, me.role === "RESTRICTED"), callStatsToday(me.uid, me.role === "RESTRICTED")]);
  const left = numbers ? numbers.filter((n) => sector === null || all || n.sector === sector).length : Number(sp.reste) || 0;
  const sectorLabel = all ? "Tous les secteurs" : sector;

  const contact = sector !== null && sp.contact ? await prisma.contact.findUnique({ where: { id: sp.contact }, include: { company: true } }) : null;
  const [history, calendar] = contact
    ? await Promise.all([
        activityFeed({ companyId: contact.companyId, categories: ["exchange", "note", "status"], limit: 30 }),
        isGoogleConfigured() ? getGoogleAccount(me.uid, "CALENDAR") : null,
      ])
    : [null, null];
  const phone = contact ? (phonesOf(contact).find((p) => phoneKey(p) === sp.num) ?? phonesOf(contact)[0] ?? null) : null;

  // Barre de stats tout en haut : la journée, et la session (depuis « Lancer la session » sur ce secteur ; au choix du secteur, elle repart à zéro).
  const statsBar =
    sector !== null ? <CallStatsBar today={calls} sessionKey={`coldcall:${sectorLabel}:${new Date().toDateString()}`} /> : <CallStatsBar today={calls} clear="coldcall:" />;
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <h1 className={pageTitle}>Séance de cold call</h1>
        <p className="text-sm text-slate-600">
          {sectorLabel ? (
            <>
              <strong className="text-slate-900">{sectorLabel}</strong> · {left.toLocaleString("fr-FR")} numéro{left > 1 ? "s" : ""} encore à appeler aujourd&apos;hui
            </>
          ) : (
            "Lance la session sur un secteur : les clients arrivent un par un, au hasard (jamais deux fois dans la journée) ; tu appelles avec le bouton du numéro."
          )}
        </p>
      </div>
      <nav className="flex flex-wrap items-center gap-3 text-sm">
        {sector !== null && (
          <Link href="/prospecter/cold-call" className="font-semibold text-slate-700 hover:underline">
            Changer de secteur
          </Link>
        )}
        <Link href="/prospecter" className="text-slate-600 hover:underline">
          Terminer
        </Link>
      </nav>
    </header>
  );

  // 1. Choix du secteur, avec les numéros libres de chacun.
  if (sector === null) {
    const pool = numbers ?? [];
    const counts = [...pool.reduce((m, n) => m.set(n.sector, (m.get(n.sector) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
    return (
      <div className="mx-auto flex max-w-[900px] flex-col gap-5">
        {statsBar}
        {header}
        {counts.length === 0 ? (
          <p className={`${card} p-5 text-sm text-slate-600`}>Aucun numéro à appeler aujourd&apos;hui : toutes les fiches jamais passées en call de démo ont été appelées.</p>
        ) : (
          <section className={`${card} flex flex-col gap-2 p-4`} data-testid="cold-sectors">
            {[["", "Tous les secteurs", pool.length] as const, ...counts.map(([name, n]) => [name, name, n] as const)].map(([value, label, n]) => (
              <ColdCallLauncher key={value || "tous"} sector={value} className={sectorRow} testId={`cold-launch-${value || "tous"}`}>
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand" aria-hidden>
                    <Play className="h-4 w-4 translate-x-px fill-current" />
                  </span>
                  <span className="truncate">{label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="tabular-nums font-normal text-slate-500">
                    {n.toLocaleString("fr-FR")} numéro{n > 1 ? "s" : ""}
                  </span>
                  <span className="text-slate-900">Lancer la session</span>
                </span>
              </ColdCallLauncher>
            ))}
          </section>
        )}
      </div>
    );
  }

  // 2. Plus de numéro (ou séance pas encore lancée) dans ce secteur.
  if (!contact || !phone) {
    return (
      <div className="mx-auto flex max-w-[900px] flex-col gap-5">
        {statsBar}
        <LastColdCallAction />
        {header}
        <section className={`${card} flex flex-col items-start gap-3 p-5`} data-testid="cold-empty">
          {sp.fin || left === 0 ? (
            <p className="text-sm text-slate-700">Plus aucun numéro à appeler aujourd&apos;hui dans ce secteur.</p>
          ) : (
            <ColdCallLauncher sector={sector} className={btn("primary")}>
              <Play aria-hidden className="h-4 w-4 fill-current" /> Lancer la session
            </ColdCallLauncher>
          )}
        </section>
      </div>
    );
  }

  // 3. Le numéro tiré : la fiche, le contact, le bouton d'appel, les résultats, puis l'historique.
  const co = contact.company;
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-5">
      {statsBar}
      <LastColdCallAction />
      {header}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className={`${card} flex flex-col gap-4 p-5`} data-testid="cold-call">
          <div className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <Link href={`/companies/${co.id}`} target="_blank" className="text-2xl font-bold tracking-tight text-slate-900 hover:underline" data-testid="cold-company">
                {co.name}
              </Link>
              <TierPill tier={co.tier} />
            </span>
            {co.website && (
              <a href={cleanHref(co.website)} target="_blank" rel="noopener noreferrer" className="self-start text-sm text-slate-600 underline hover:text-slate-900">
                {shortUrl(co.website)} ↗
              </a>
            )}
            {(co.sector || co.city) && <p className="text-sm text-slate-500">{[co.sector, co.city].filter(Boolean).join(" · ")}</p>}
          </div>
          <div className="flex flex-col gap-1 rounded-xl border border-slate-200 p-4">
            <p className="text-base font-semibold text-slate-900">
              {contact.name}
              {contact.isDecisionMaker && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">Décideur</span>}
            </p>
            {contact.role && <p className="text-sm text-slate-500">{contact.role}</p>}
            {/* L'appel ne part jamais tout seul : ce bouton le lance (et le relance si occupé, coupé…). */}
            <a href={`tel:${phone.replace(/\s/g, "")}`} className={`${btn("secondary", "lg")} mt-2 self-start`} data-testid="cold-phone" title="Appeler">
              <PhoneIcon className="h-5 w-5 text-violet-600" /> {formatPhone(phone)}
            </a>
          </div>
          {/* Un clic sur une réponse l'enregistre et affiche aussitôt l'entreprise suivante (sans l'appeler). */}
          <ColdCallOutcome
            sector={sector}
            companyName={co.name}
            key={`${contact.id}-${sp.num}`}
            companyId={co.id}
            channel="CALL"
            email={contact.email}
            googleReady={Boolean(calendar)}
            status={co.status}
            tier={co.tier}
            contactId={contact.id}
          />
          <ColdCallLauncher sector={sector} shortcut className={`${btn("primary", "lg")} w-full`} testId="cold-next">
            Client suivant <span className="font-normal opacity-75">(touche →)</span>
          </ColdCallLauncher>
        </section>
        <section className={`${card} flex flex-col gap-3 p-5`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Historique</h2>
            <Link href={`/companies/${co.id}#historique`} target="_blank" className="text-xs font-semibold text-slate-700 underline hover:text-slate-900">
              Fiche complète ↗
            </Link>
          </div>
          <HistoryTimeline items={history?.items ?? []} empty="Aucun échange avec cette entreprise pour l'instant." />
        </section>
      </div>
    </div>
  );
}
