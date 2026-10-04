import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySessionToken, type SessionPayload } from "@/lib/session";

const actingAs = new AsyncLocalStorage<SessionPayload>();

/**
 * Tâches planifiées (synchro Gmail, journée préparée…) : le code tourne « au nom de » la personne concernée, sans session,
 * exactement comme si elle avait cliqué (mêmes règles, mêmes droits, son nom dans l'historique).
 */
export function runAs<T>(user: { id: string; name: string; displayName: string; role: SessionPayload["role"] }, job: () => Promise<T>) {
  return actingAs.run({ uid: user.id, name: user.name, displayName: user.displayName, role: user.role, exp: Date.now() + 15 * 60_000 }, job);
}

export async function currentUser() {
  const acting = actingAs.getStore();
  if (acting) return acting;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}
