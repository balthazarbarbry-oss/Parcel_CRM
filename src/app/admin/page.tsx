import { redirect } from "next/navigation";
import { currentUser } from "@/lib/currentUser";
import { AdminSection } from "@/components/admin/AdminSection";

export const metadata = { title: "Admin" };

export const dynamic = "force-dynamic";

/** L'Admin est désormais un onglet de Gestion ; un profil restreint (sans accès à Gestion) garde cette page. */
export default async function AdminPage() {
  const me = await currentUser();
  if (me && me.role !== "RESTRICTED") redirect("/gestion#admin");
  return <AdminSection showTitle />;
}
