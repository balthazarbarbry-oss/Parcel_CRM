import Link from "next/link";
import { Suspense } from "react";
import { HeaderHeight } from "@/components/HeaderHeight";
import { cookies } from "next/headers";
import { logout } from "@/app/auth-actions";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";
import { History, LogOut } from "lucide-react";
import { RailLinks, type RailItem } from "@/components/NavLinks";
import { MailboxSyncer } from "@/components/MailboxSyncer";
import { NotificationCenter } from "@/components/NotificationCenter";
import { MessagesLink } from "@/components/messages/MessagesLink";
import { CommandPalette, PaletteButton } from "@/components/CommandPalette";
import { CompanyPeek } from "@/components/CompanyPeek";
import { prisma } from "@/lib/prisma";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";
import { endOfDay } from "date-fns";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { ThemeToggle } from "@/components/ThemeToggle";

// Barre d'icônes (maquette « verre fumé ») : Ma journée, Listes (prospection, pipeline, liste), Prospecter, Tri, Clients,
// Relations, Agenda, Pilotage, Gestion. Chaque espace a sa sous-navigation (SpaceNav). L'Historique est dans la barre du haut, à côté de la sonnette.
// L'Admin est un onglet de Gestion : seul un profil restreint (sans Gestion) garde son lien direct.
// Les Sales (profils restreints) arrivent sur les Listes (« / » les y envoie) : leur journée est sur /mon-suivi.
// Un compte qui ne prospecte pas n'a pas « Prospecter ».
const railFor = (isAdmin: boolean, c: { replies: number; followReplies: number; relationsDue: number }, prospects = true): RailItem[] => [
  { href: isAdmin ? "/" : "/mon-suivi", label: "Ma journée", icon: "journee", match: isAdmin ? ["/", "/today"] : ["/mon-suivi", "/today"] },
  { href: "/listes", label: "Listes", icon: "listes", match: ["/listes", "/companies"] },
  ...(prospects
    ? [
        {
          href: c.replies > 0 ? "/prospecter?canal=EMAIL" : "/prospecter",
          label: "Prospecter",
          icon: "prospecter" as const,
          match: ["/prospecter"],
          badge: c.replies,
          title: c.replies > 0 ? `${c.replies} réponse(s) de prospects à traiter` : "Prospecter",
        },
      ]
    : []),
  { href: "/tri", label: "Tri", icon: "tri", match: ["/tri"], title: "Trier les fiches : pertinence et contacts, une par une" },
  {
    href: c.followReplies > 0 ? "/suivre?canal=EMAIL" : "/suivre",
    label: "Clients",
    icon: "clients",
    match: ["/suivre"],
    badge: c.followReplies,
    title: c.followReplies > 0 ? `${c.followReplies} réponse(s) de clients à traiter` : "Clients : démo planifiée et étapes d'après",
  },
  {
    href: "/relations",
    label: "Relations",
    icon: "relations",
    match: ["/relations"],
    badge: c.relationsDue,
    title: c.relationsDue > 0 ? `${c.relationsDue} relation(s) à recontacter` : "Relations proches : une fiche par personne",
  },
  { href: "/calendar", label: "Agenda", icon: "agenda", match: ["/calendar"] },
  { href: "/semaine", label: "Pilotage", icon: "pilotage", match: ["/semaine", "/marche", "/tableau-de-bord", "/cycle", "/pnl"], title: "Pilotage : prospection, marché, tri, cycle de vente, P&L" },
  isAdmin
    ? { href: "/gestion", label: "Gestion", icon: "gestion", match: ["/gestion"] }
    : { href: "/extension", label: "Extension LinkedIn", icon: "extension", match: ["/extension"], title: "Extension LinkedIn : installation et clé" },
  ...(isAdmin ? [] : [{ href: "/admin", label: "Admin", icon: "admin" as const, match: ["/admin"] }]),
];

const iconLink = "flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-500/15 hover:text-slate-900";

function Brand() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-white.png" alt="" className="logo-adaptive h-8 w-auto" />
      <span className="hidden text-xl font-semibold tracking-tight sm:inline">Parcel</span>
      <span className="hidden rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:inline">CRM</span>
    </>
  );
}

export async function NavBar() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return (
      <header className="border-b border-black/10 bg-[var(--bar)] text-slate-900">
        <div className="mx-auto flex w-full max-w-[1440px] items-center gap-2.5 px-6 py-3">
          <Brand />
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
  let relationsDue = 0;
  try {
    // Réponses de prospects détectées dans Gmail et pas encore traitées : celles des prospects vont à « Prospecter », celles des clients en suivi à « Suivre ».
    const replies = (scope: Prisma.CalendarEntryWhereInput) =>
      prisma.calendarEntry.count({
        where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, OR: [{ ownerId: session.uid }, { ownerId: null }], AND: [ENTRY_IN_PIPELINE, scope] },
      });
    [mailAccount, replyCount, followReplyCount, relationsDue] = await Promise.all([
      getGoogleAccount(session.uid, "MAIL"),
      replies(ENTRY_PROSPECTING),
      replies(ENTRY_FOLLOW),
      prisma.relation.count({ where: { ownerId: session.uid, nextContactAt: { lte: endOfDay(new Date()) } } }),
    ]);
  } catch (e) {
    console.error("Barre de navigation : données facultatives indisponibles", e);
  }

  return (
    <>
      {/* Barre d'icônes : pilule en verre qui flotte à gauche (en bas sur téléphone), comme la maquette. */}
      <nav
        aria-label="Espaces"
        data-testid="rail"
        className="rail fixed z-30 flex items-center gap-1 rounded-full p-1.5 max-md:bottom-[calc(8px+env(safe-area-inset-bottom))] max-md:left-1/2 max-md:max-w-[calc(100vw-16px)] max-md:-translate-x-1/2 max-md:gap-0 max-md:overflow-x-auto max-md:p-1 md:left-5 md:top-1/2 md:-translate-y-1/2 md:flex-col"
      >
        <Link href="/" aria-label="Parcel CRM" className="hidden h-10 w-10 items-center justify-center md:flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="" className="logo-adaptive h-6 w-auto" />
        </Link>
        <span aria-hidden className="mx-auto hidden h-px w-6 bg-slate-500/30 md:block" />
        <RailLinks items={railFor(isAdmin, { replies: replyCount, followReplies: followReplyCount, relationsDue }, session.prospects !== false)} />
        <span aria-hidden className="mx-auto hidden h-px w-6 bg-slate-500/30 md:block" />
        <form action={logout}>
          <button title="Déconnexion" aria-label="Déconnexion" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-500/15 hover:text-slate-900 max-md:w-9">
            <LogOut aria-hidden className="h-[18px] w-[18px]" />
          </button>
        </form>
      </nav>

      {/* Barre d'outils, en haut du panneau : la page défile dessous (verre). */}
      <header className="glass-bar sticky top-0 z-20 border-b border-black/5">
        <HeaderHeight />
        <div data-testid="tools-bar" role="toolbar" aria-label="Outils" className="flex items-center gap-1 px-4 py-3 sm:px-6">
          <Link href="/" className="mr-2 flex shrink-0 items-center gap-2.5 md:hidden" aria-label="Parcel CRM, tableau de bord">
            <Brand />
          </Link>
          <PaletteButton />
          <div className="ml-auto flex items-center gap-0.5">
            <ShortcutsHelp />
            <Link href="/historique" title="Historique de toute l'équipe" aria-label="Historique" className={iconLink} data-testid="history-link">
              <History aria-hidden className="h-[18px] w-[18px]" />
            </Link>
            <NotificationCenter />
            <MessagesLink className={iconLink} />
            <ThemeToggle className={iconLink} />
            <span className="ml-2 flex items-center gap-2 whitespace-nowrap text-sm font-medium text-slate-600">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-xs font-bold text-on-brand ring-2 ring-brand-soft/40" aria-hidden>
                {session.displayName.charAt(0).toUpperCase()}
              </span>
              <span className="hidden lg:inline">{session.displayName}</span>
            </span>
          </div>
        </div>
      </header>
      {hasGmailAccess(mailAccount) && <MailboxSyncer />}
      <CommandPalette isAdmin={isAdmin} />
      <Suspense fallback={null}>
        <CompanyPeek />
      </Suspense>
    </>
  );
}
