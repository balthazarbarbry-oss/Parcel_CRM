import type { Instrumentation } from "next";

export function register() {
  // Les serveurs Vercel tournent en UTC par défaut : on force l'heure française
  // pour que les heures saisies (tâches, calendrier) soient correctement interprétées.
  process.env.TZ = "Europe/Paris";
}

/** Toute erreur serveur (page, action, route) prévient les administrateurs par mail, en plus des journaux. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { alertAdmins } = await import("@/lib/alerts");
  const message = err instanceof Error ? err.message : String(err);
  const digest = typeof err === "object" && err && "digest" in err ? String(err.digest) : "";
  // Les redirections et pages introuvables passent aussi par ici : ce ne sont pas des pannes.
  if (/^NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR)/.test(digest)) return;
  await alertAdmins(`Erreur sur ${context.routePath}`, `${request.method} ${request.path}\n${message}${digest ? `\nidentifiant : ${digest}` : ""}`);
};
