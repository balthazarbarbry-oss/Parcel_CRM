import type { PipelineStatus, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { gptDenied, gptUser } from "@/lib/extensionAuth";
import { PRE_DEMO_STATUSES, pipelineStatusLabels, reachOf, statusKey, statusLabel } from "@/lib/labels";

export const dynamic = "force-dynamic";

const has = (v: string) => ({ contains: v, mode: "insensitive" as const });

/** ChatGPT : entreprises du CRM filtrées (texte, secteur, statut, tier, commercial), 50 au plus, les dernières modifiées d'abord, avec le total. */
export async function GET(request: Request) {
  if (!(await gptUser(request))) return gptDenied();
  const sp = new URL(request.url).searchParams;
  const text = (k: string) => sp.get(k)?.trim() || undefined;
  const [q, sector, status, tier, owner] = ["q", "sector", "status", "tier", "owner"].map(text);
  const where: Prisma.CompanyWhereInput = {
    AND: [
      q ? { OR: [{ name: has(q) }, { legalName: has(q) }, { website: has(q) }, { city: has(q) }, { tags: { has: q } }] } : {},
      sector ? { sector: has(sector) } : {},
      status === "PROSPECT" ? { status: { in: PRE_DEMO_STATUSES } } : status && status in pipelineStatusLabels ? { status: status as PipelineStatus } : {},
      tier ? { tier } : {},
      owner ? { assignedTo: { displayName: has(owner) } } : {},
    ],
  };
  const take = Math.min(Number(sp.get("limit")) || 30, 50);
  const [total, companies] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take,
      include: { assignedTo: { select: { displayName: true } }, contacts: { select: { email: true, email2: true, phone: true, phone2: true, stoppedChannels: true } } },
    }),
  ]);
  const origin = new URL(request.url).origin;
  return Response.json({
    total,
    companies: companies.map((c) => ({
      id: c.id,
      name: c.name,
      status: statusLabel(statusKey(c, reachOf(c.contacts))),
      sector: c.sector,
      tier: c.tier,
      cms: c.cms,
      city: c.city,
      website: c.website,
      owner: c.assignedTo?.displayName ?? null,
      contacts: c.contacts.length,
      updatedAt: c.updatedAt,
      url: `${origin}/companies/${c.id}`,
    })),
  });
}
