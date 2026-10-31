import { ClientBoard } from "@/components/ClientBoard";
import { clientBoard } from "@/lib/clientBoard";
import { currentUser } from "@/lib/currentUser";

/** « Clients » (/suivre) : tous les clients de « Call de démo planifié » jusqu'au déploiement. */
export async function FollowOverview() {
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  // Toute l'équipe voit tous les clients (chaque ligne porte l'initiale de son responsable) ; un profil restreint ne voit que les siens.
  const clients = await clientBoard(restricted ? { assignedToId: user?.uid ?? "" } : {});
  return <ClientBoard clients={clients} canEdit={!restricted} />;
}
