import Link from "next/link";
import { cookies } from "next/headers";
import { logout } from "@/app/auth-actions";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { MailboxSyncer } from "@/components/MailboxSyncer";
import { CommandPalette, PaletteButton } from "@/components/CommandPalette";
import { prisma } from "@/lib/prisma";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";

const navLinkClass = "rounded-md bg-white text-blue-950 font-semibold px-4 py-2 hover:bg-blue-50 transition-colors whitespace-nowrap";

const links = [
  { href: "/", label: "Suivi" },
  { href: "/companies", label: "Entreprises" },
  { href: "/produits", label: "Produits" },
  { href: "/admin", label: "Admin" },
];

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export async function NavBar() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return (
      <header className="bg-[#0a1029] text-white">
        <div className="mx-auto w-full max-w-6xl px-6 py-4 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-10 w-auto" />
          <span className="font-semibold tracking-tight text-2xl">CRM</span>
        </div>
      </header>
    );
  }

  const isAdmin = session.role !== "RESTRICTED";
  // Décor de la barre (pastille des réponses, synchronisation Gmail) : ne doit jamais empêcher la page de s'afficher, même si la base
  // n'est pas à jour (le diagnostic est affiché par la page d'erreur).
  let mailAccount: Awaited<ReturnType<typeof getGoogleAccount>> = null;
  let replyCount = 0;
  let followReplyCount = 0;
  try {
    // Réponses de prospects détectées dans Gmail et pas encore traitées : celles des prospects vont à « Prospecter », celles des clients en suivi à « Suivre ».
    const replies = (scope: Prisma.CalendarEntryWhereInput) =>
      prisma.calendarEntry.count({
        where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, OR: [{ ownerId: session.uid }, { ownerId: null }], AND: [ENTRY_IN_PIPELINE, scope] },
      });
    [mailAccount, replyCount, followReplyCount] = await Promise.all([getGoogleAccount(session.uid, "MAIL"), replies(ENTRY_PROSPECTING), replies(ENTRY_FOLLOW)]);
  } catch (e) {
    console.error("Barre de navigation : données facultatives indisponibles", e);
  }

  return (
    <header className="bg-[#0a1029] text-white sticky top-0 z-10 shadow-sm">
      {/* Grand écran : « CRM », les onglets centrés dans l'espace restant, puis les icônes et le reste à droite. Écran plus étroit : les onglets passent sur une seconde ligne, centrés. */}
      <div className="mx-auto w-full max-w-7xl px-6 py-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 xl:flex-nowrap">
        <Link href="/" className="order-1 flex items-center gap-3 shrink-0" aria-label="CRM">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-10 w-auto" />
          <span className="font-semibold tracking-tight text-2xl">CRM</span>
        </Link>
        <nav className="order-3 w-full xl:order-2 xl:w-auto xl:flex-1 flex gap-2 text-sm flex-wrap items-center justify-center">
          {links.map((link) =>
            link.href === "/companies" ? (
              <LastCompaniesLink key={link.href} className={navLinkClass}>
                {link.label}
              </LastCompaniesLink>
            ) : (
              <Link key={link.href} href={link.href} className={navLinkClass}>
                {link.label}
              </Link>
            )
          )}
        </nav>
        <div className="order-2 xl:order-3 flex items-center gap-3 xl:shrink-0 flex-wrap justify-center w-full sm:w-auto sm:justify-end">
          <div className="flex items-center gap-1.5">
            <PaletteButton />
            <Link
              href="/calendar"
              title="Calendrier"
              aria-label="Calendrier"
              className="h-10 w-10 flex items-center justify-center rounded-md hover:bg-white/10 transition-colors"
            >
              <CalendarIcon />
            </Link>
            {isAdmin && (
              <Link
                href="/gestion"
                title="Gestion"
                aria-label="Gestion"
                className="h-10 w-10 flex items-center justify-center rounded-md hover:bg-white/10 transition-colors"
              >
                <GearIcon />
              </Link>
            )}
          </div>
          <Link
            href="/tri"
            title="Trier les fiches : pertinence et contacts, une par une"
            className="rounded-md bg-amber-800 text-white font-semibold px-3.5 py-1.5 text-[15px] hover:bg-amber-700 transition-colors"
          >
            Tri
          </Link>
          <Link
            href={replyCount > 0 ? "/prospecter?canal=EMAIL" : "/prospecter"}
            title={replyCount > 0 ? `${replyCount} réponse(s) de prospects à traiter` : undefined}
            className="rounded-md bg-violet-500 text-white font-semibold px-3.5 py-1.5 text-[15px] hover:bg-violet-400 transition-colors"
          >
            Prospecter
            {replyCount > 0 && <span className="ml-1.5 rounded-full bg-emerald-400 text-emerald-950 text-xs font-bold px-1.5 py-0.5">{replyCount}</span>}
          </Link>
          <Link
            href={followReplyCount > 0 ? "/suivre?canal=EMAIL" : "/suivre"}
            title={followReplyCount > 0 ? `${followReplyCount} réponse(s) de clients à traiter` : "Clients : démo planifiée et étapes d'après"}
            className="rounded-md bg-sky-300 text-sky-950 font-semibold px-3.5 py-1.5 text-[15px] hover:bg-sky-200 transition-colors"
          >
            Clients
            {followReplyCount > 0 && <span className="ml-1.5 rounded-full bg-emerald-500 text-white text-xs font-bold px-1.5 py-0.5">{followReplyCount}</span>}
          </Link>
          <Link
            href="/today"
            className="rounded-md bg-white text-blue-950 font-semibold px-3.5 py-1.5 text-[15px] hover:bg-blue-50 transition-colors"
          >
            Aujourd&apos;hui
          </Link>
          <div className="flex items-center gap-2 text-sm text-blue-100 whitespace-nowrap">
            <span>{session.displayName}</span>
            <form action={logout}>
              <button className="underline hover:text-white">Déconnexion</button>
            </form>
          </div>
        </div>
      </div>
      {hasGmailAccess(mailAccount) && <MailboxSyncer />}
      <CommandPalette isAdmin={isAdmin} />
    </header>
  );
}
