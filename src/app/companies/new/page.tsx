import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { NewCompanyForm } from "@/components/NewCompanyForm";
import { getSectorOptions } from "@/lib/sectorSettings";

export const metadata = { title: "Nouvelle entreprise" };

export const dynamic = "force-dynamic";

export default async function NewCompanyPage() {
  const [user, users, sectors, groups] = await Promise.all([
    currentUser(),
    prisma.user.findMany({ where: { prospects: true }, orderBy: { createdAt: "asc" } }),
    getSectorOptions(),
    prisma.company.findMany({ where: { members: { some: {} } }, select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Nouvelle entreprise</h1>
      <NewCompanyForm users={users.map((u) => ({ id: u.id, displayName: u.displayName }))} meId={user?.uid ?? null} sectors={sectors} groups={groups.map((g) => g.name)} />
    </div>
  );
}
