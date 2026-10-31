import Link from "next/link";
import { redirect } from "next/navigation";
import { format, formatDistanceToNowStrict } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { restoreDeletedCompany } from "@/app/actions";
import { purgeTrash, TRASH_DAYS } from "@/lib/trash";
import { EmptyTrashButton } from "@/components/EmptyTrashButton";
import { btn, card, pageTitle } from "@/lib/ui";

export const metadata = { title: "Corbeille" };

export const dynamic = "force-dynamic";

/** Corbeille : les fiches supprimées restent récupérables 30 jours (réservé aux administrateurs). */
export default async function TrashPage() {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") redirect("/companies");
  await purgeTrash();
  // « Vider la corbeille » n'efface que ce qui est affiché ici (une fiche supprimée après l'affichage reste).
  const shownAt = new Date().toISOString();
  const [rows, users] = await Promise.all([
    prisma.deletedCompany.findMany({ orderBy: { deletedAt: "desc" }, select: { id: true, name: true, deletedAt: true, deletedById: true } }),
    prisma.user.findMany({ select: { id: true, displayName: true } }),
  ]);
  const who = (id: string | null) => users.find((u) => u.id === id)?.displayName ?? "—";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/companies" className="text-sm font-medium text-slate-500 hover:text-slate-900">← Entreprises</Link>
        <h1 className={`${pageTitle} mt-2`}>Corbeille</h1>
        <p className="text-sm text-slate-500">Les fiches supprimées y restent {TRASH_DAYS} jours avec leurs contacts, leur historique et leurs tâches, puis disparaissent.</p>
      </div>
      <EmptyTrashButton count={rows.length} shownAt={shownAt} />
      <ul className={`${card} divide-y divide-slate-100`}>
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="font-semibold text-slate-900">{r.name}</span>
            <span className="text-slate-500">
              supprimée le {format(r.deletedAt, "dd/MM/yyyy à HH:mm")} par {who(r.deletedById)} · effacée{" "}
              {formatDistanceToNowStrict(new Date(r.deletedAt.getTime() + TRASH_DAYS * 86_400_000), { locale: fr, addSuffix: true })}
            </span>
            <form
              className="ml-auto"
              action={async () => {
                "use server";
                redirect(`/companies/${await restoreDeletedCompany(r.id)}`);
              }}
            >
              <button className={btn("secondary", "sm")}>Restaurer</button>
            </form>
          </li>
        ))}
        {rows.length === 0 && <li className="px-5 py-6 text-sm text-slate-500">La corbeille est vide.</li>}
      </ul>
    </div>
  );
}
