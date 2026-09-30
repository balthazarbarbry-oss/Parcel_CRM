import Link from "next/link";
import { notFound } from "next/navigation";
import { endOfDay, format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { getGoogleAccount } from "@/lib/google";
import { sessions } from "@/lib/sessions";
import { SessionRunner } from "@/components/SessionRunner";
import { voletOrder } from "@/lib/labels";
import { withCompany } from "@/lib/entries";
import type { Prisma, TemplateChannel, Volet } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";

export const dynamic = "force-dynamic";

const channelByKey: Record<string, TemplateChannel> = {
  mail: "EMAIL",
  linkedin: "LINKEDIN",
  call: "CALL",
};

export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string }>;
  searchParams: Promise<{ date?: string; who?: string; volet?: string }>;
}) {
  const { type } = await params;
  const def = sessions.find((s) => s.key === type);
  const channel = channelByKey[type];
  if (!def || !channel) notFound();

  const { date: dateParam, who: whoParam, volet: voletParam } = await searchParams;
  const volet = (voletOrder.includes(voletParam as Volet) ? voletParam : "all") as Volet | "all";
  const parsedDay = dateParam ? new Date(`${dateParam}T00:00`) : new Date();
  const viewDay = Number.isNaN(parsedDay.getTime()) ? new Date() : parsedDay;
  const dayKey = format(viewDay, "yyyy-MM-dd");
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  const who = restricted ? "me" : (whoParam ?? "me");

  // Règle de chargement : filtre par responsable en base ; un profil restreint ne voit que ses propres tâches ;
  // une session ne charge que 300 tâches, les plus récentes (les tâches en retard s'accumulent avec les séquences).
  const ownerWhere: Prisma.CalendarEntryWhereInput = restricted
    ? { ownerId: user?.uid ?? "" }
    : who === "all"
      ? {}
      : { OR: [{ ownerId: who === "me" ? (user?.uid ?? "") : who }, { ownerId: null }] };

  const [recent, templates] = await Promise.all([
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: { in: def.types }, date: { lte: endOfDay(viewDay) }, AND: [ENTRY_IN_PIPELINE], ...ownerWhere, ...(volet === "all" ? {} : { volet }) },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { company: true, contact: true },
    }),
    prisma.emailTemplate.findMany({ where: { channel }, orderBy: { createdAt: "desc" } }),
  ]);
  const entries = withCompany(recent).reverse(); // ordre chronologique

  const mailAccount = type === "mail" && user ? await getGoogleAccount(user.uid, "MAIL") : null;

  const backHref = `/today?date=${dayKey}${who !== "me" ? `&who=${who}` : ""}${volet !== "all" ? `&volet=${volet}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={backHref} className="text-sm text-slate-500 hover:text-slate-900">
          ← Retour à Aujourd&apos;hui
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight mt-1">
          Session {def.title} <span className="text-slate-400 font-normal">· {format(viewDay, "dd/MM/yyyy")}</span>
        </h1>
      </div>

      <SessionRunner
        type={type as "mail" | "linkedin" | "call"}
        gmailAccountEmail={mailAccount?.email ?? null}
        entries={entries.map((e) => ({
          id: e.id,
          companyId: e.companyId,
          companyName: e.company.name,
          companyLinkedin: e.company.linkedin,
          companyWebsite: e.company.website,
          companySector: e.company.sector,
          companyCity: e.company.city,
          companyScore: e.company.score,
          companySize: e.company.size,
          companyRevenue: e.company.revenue,
          companyNotes: e.company.notes,
          companyProductCount: e.company.productCount,
          companyAvgPrice: e.company.avgPrice,
          companyMonthlyVisits: e.company.monthlyVisits,
          contactName: e.contact?.name ?? null,
          contactEmail: e.contact?.email ?? null,
          contactPhone: e.contact?.phone ?? null,
          followUpNumber: e.followUpNumber,
          type: e.type,
          notes: e.notes,
        }))}
        templates={templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))}
      />
    </div>
  );
}
