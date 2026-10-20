import Link from "next/link";
import { HeaderHeight } from "@/components/HeaderHeight";
import { cookies } from "next/headers";
import { logout } from "@/app/auth-actions";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";
import { CalendarDays, ChartLine, History, LogOut, Puzzle, Settings } from "lucide-react";
import { NavModes, NavTabs } from "@/components/NavLinks";
import { MailboxSyncer } from "@/components/MailboxSyncer";
import { NotificationCenter } from "@/components/NotificationCenter";
import { MessagesLink } from "@/components/messages/MessagesLink";
import { CommandPalette, PaletteButton } from "@/components/CommandPalette";
import { prisma } from "@/lib/prisma";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";
import { endOfDay, startOfDay } from "date-fns";
import { CallSlotPill } from "@/components/CallSlotPill";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { getCallSlots } from "@/lib/callSlotSettings";
import type { Slot } from "@/lib/callSlots";

// Espaces (Ma journée, Listes, Clients, Relations) plus les Entreprises ; le Pilotage est une icône des outils. Chaque espace a sa sous-navigation (SpaceNav).
// L'Admin est un onglet de Gestion : seul un profil restreint (sans Gestion) garde son lien direct.
// Les Sales (profils restreints) arrivent sur les Listes (« / » les y envoie) : leur journée est sur /mon-suivi.
const linksFor = (isAdmin: boolean, followReplies: number, relationsDue: number) => [
  { href: isAdmin ? "/" : "/mon-suivi", label: "Ma journée", match: isAdmin ? ["/", "/today"] : ["/mon-suivi", "/today"] },
  { href: "/listes", label: "Listes" },
  {
    href: followReplies > 0 ? "/suivre?canal=EMAIL" : "/suivre",
    label: "Clients",
    match: ["/suivre"],
    badge: followReplies,
    title: followReplies > 0 ? `${followReplies} réponse(s) de clients à traiter` : "Clients : démo planifiée et étapes d'après",
  },
  {
    href: "/relations",
    label: "Relations",
    badge: relationsDue,
    title: relationsDue > 0 ? `${relationsDue} relation(s) à recontacter` : "Relations proches : une fiche par personne",
  },
  { href: "/companies", label: "Entreprises" },
  ...(isAdmin ? [] : [{ href: "/admin", label: "Admin" }]),
];

const iconLink = "flex h-9 w-9 items-center justify-center rounded-lg text-blue-100/80 transition-colors hover:bg-white/10 hover:text-white";

function Brand() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-white.png" alt="" className="h-8 w-auto" />
      <span className="text-xl font-semibold tracking-tight">Parcel</span>
      <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-blue-100">CRM</span>
    </>
  );
}

export async function NavBar() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return (
      <header className="bg-[#0a1029] text-white">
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
  let slots: Slot[] = [];
  let callsToday = 0;
  let relationsDue = 0;
  try {
    // Réponses de prospects détectées dans Gmail et pas encore traitées : celles des prospects vont à « Prospecter », celles des clients en suivi à « Suivre ».
    const replies = (scope: Prisma.CalendarEntryWhereInput) =>
      prisma.calendarEntry.count({
        where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, OR: [{ ownerId: session.uid }, { ownerId: null }], AND: [ENTRY_IN_PIPELINE, scope] },
      });
    [mailAccount, replyCount, followReplyCount, slots, callsToday, relationsDue] = await Promise.all([
      getGoogleAccount(session.uid, "MAIL"),
      replies(ENTRY_PROSPECTING),
      replies(ENTRY_FOLLOW),
      getCallSlots(),
      prisma.calendarEntry.count({ where: { ownerId: session.uid, status: "DONE", type: "CALL", completedAt: { gte: startOfDay(new Date()) } } }),
      prisma.relation.count({ where: { ownerId: session.uid, nextContactAt: { lte: endOfDay(new Date()) } } }),
    ]);
  } catch (e) {
    console.error("Barre de navigation : données facultatives indisponibles", e);
  }

  const modes = [
    { key: "tri", href: "/tri", match: "/tri", label: "Tri", title: "Trier les fiches : pertinence et contacts, une par une", className: "bg-amber-800 text-white hover:bg-amber-700" },
    {
      key: "prospecter",
      href: replyCount > 0 ? "/prospecter?canal=EMAIL" : "/prospecter",
      match: "/prospecter",
      label: "Prospecter",
      title: replyCount > 0 ? `${replyCount} réponse(s) de prospects à traiter` : undefined,
      badge: replyCount,
      className: "bg-violet-500 text-white hover:bg-violet-400",
    },
  ];

  return (
    <header className="sticky top-0 z-10 bg-[#0a1029] text-white shadow-sm">
      <HeaderHeight />
      {/* Grand écran, sur une ligne : la marque, les outils en icônes (la recherche aussi), les onglets des pages, puis les modes de travail. Écran plus étroit : outils et onglets passent sur une seconde ligne. */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6 sm:py-3 2xl:flex-nowrap">
        <Link href="/" className="order-1 flex shrink-0 items-center gap-2.5" aria-label="Parcel CRM, tableau de bord">
          <Brand />
        </Link>
        {/* Téléphone : onglets et outils sur une seule ligne qui défile, pour laisser la place à la page. */}
        <nav aria-label="Pages" className="order-3 flex w-full items-center gap-1 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 md:flex-wrap 2xl:order-2 2xl:w-auto 2xl:flex-1">
          {/* Outils (recherche, notifications, messages, agenda, pilotage, historique, gestion) à gauche, onglets des pages à droite. */}
          <div aria-label="Outils" role="toolbar" data-testid="tools-bar" className="flex items-center gap-0.5">
            <PaletteButton />
            <ShortcutsHelp />
            <NotificationCenter />
            <MessagesLink className={iconLink} />
            <Link href="/calendar" title="Agenda" aria-label="Agenda" className={iconLink}>
              <CalendarDays aria-hidden className="h-5 w-5" />
            </Link>
            <Link href="/semaine" title="Pilotage : semaine, tableau de bord, cycle de vente, P&L" aria-label="Pilotage" className={iconLink}>
              <ChartLine aria-hidden className="h-5 w-5" />
            </Link>
            <Link href="/historique" title="Historique de toute l'équipe" aria-label="Historique" className={iconLink}>
              <History aria-hidden className="h-5 w-5" />
            </Link>
            {isAdmin ? (
              <Link href="/gestion" title="Gestion" aria-label="Gestion" className={iconLink}>
                <Settings aria-hidden className="h-5 w-5" />
              </Link>
            ) : (
              <Link href="/extension" title="Extension LinkedIn : installation et clé" aria-label="Extension LinkedIn" className={iconLink}>
                <Puzzle aria-hidden className="h-5 w-5" />
              </Link>
            )}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <NavTabs links={linksFor(isAdmin, followReplyCount, relationsDue)} />
          </div>
        </nav>
        <div className="order-2 flex flex-wrap items-center justify-end gap-2 2xl:order-3 2xl:shrink-0">
          <CallSlotPill slots={slots} callsToday={callsToday} />
          <NavModes modes={modes} />
          <div className="ml-1 flex items-center gap-2 whitespace-nowrap border-l border-white/15 pl-3 text-sm text-blue-100">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-xs font-bold text-white" aria-hidden>
              {session.displayName.charAt(0).toUpperCase()}
            </span>
            <span className="hidden sm:inline">{session.displayName}</span>
            <form action={logout}>
              <button title="Déconnexion" aria-label="Déconnexion" className="flex h-8 w-8 items-center justify-center rounded-lg text-blue-100/80 hover:bg-white/10 hover:text-white">
                <LogOut aria-hidden className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
      {hasGmailAccess(mailAccount) && <MailboxSyncer />}
      <CommandPalette isAdmin={isAdmin} />
    </header>
  );
}
