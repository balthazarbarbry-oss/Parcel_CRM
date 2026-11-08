import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, verifySessionToken, type SessionPayload } from "@/lib/session";

const actingAs = new AsyncLocalStorage<SessionPayload>();

/**
 * Tâches planifiées (synchro Gmail, journée préparée…) : le code tourne « au nom de » la personne concernée, sans session,
 * exactement comme si elle avait cliqué (mêmes règles, mêmes droits, son nom dans l'historique).
 */
export function runAs<T>(user: { id: string; name: string; displayName: string; role: SessionPayload["role"] }, job: () => Promise<T>) {
  return actingAs.run({ uid: user.id, name: user.name, displayName: user.displayName, role: user.role, exp: Date.now() + 15 * 60_000 }, job);
}

const signedSession = async () => verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);

/**
 * Session du cookie recoupée avec la base, une fois par requête (cache : une seule lecture par clé primaire, partagée par la page,
 * la barre du haut et leurs composants ; hors rendu, dans une action ou une route, chaque appel relit). Un compte supprimé perd
 * l'accès tout de suite : cookie effacé, retour à /login (bien des pages lisent une absence de compte comme un administrateur, le
 * proxy n'ayant jamais laissé passer de requête sans session). Un changement de rôle, de nom ou de prospection vaut sans se reconnecter.
 */
const sessionUser = cache(async (): Promise<SessionPayload | null> => {
  const session = await signedSession();
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.uid }, select: { name: true, displayName: true, role: true, prospects: true } });
  if (!user) {
    // Action ou route : cookie effacé sur place. Rendu d'une page (cookies en lecture seule) : par la route /deconnexion, sans quoi
    // la barre du haut de /login y renverrait en boucle.
    try {
      (await cookies()).delete(SESSION_COOKIE);
    } catch {
      redirect("/deconnexion");
    }
    redirect("/login");
  }
  return { ...session, ...user };
});

export async function currentUser() {
  return actingAs.getStore() ?? sessionUser();
}

/** Auteur d'une écriture, pour le journal d'activité : la signature suffit (pas de lecture en base à chaque écriture d'une action). */
export async function currentUid() {
  return (actingAs.getStore() ?? (await signedSession()))?.uid ?? null;
}
