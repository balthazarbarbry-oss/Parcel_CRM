export function register() {
  // Les serveurs Vercel tournent en UTC par défaut : on force l'heure française
  // pour que les heures saisies (tâches, calendrier) soient correctement interprétées.
  process.env.TZ = "Europe/Paris";
}
