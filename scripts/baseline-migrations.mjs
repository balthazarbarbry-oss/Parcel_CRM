// À lancer UNE fois sur la base de production, avant le premier déploiement qui applique les migrations tout seul (« vercel-build »).
// Jusqu'ici, les migrations étaient lancées à la main dans Supabase : Prisma ne sait pas lesquelles sont déjà en place. On lui
// indique que toutes celles d'avant le 4 octobre 2026 le sont ; les suivantes seront appliquées automatiquement à chaque déploiement.
//   DATABASE_URL=… DIRECT_URL=… npm run db:baseline
import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";

const LAST_MANUAL = "20260930230000_management_tasks_in_calendar";
// « migrate status » liste les migrations que Prisma croit encore à appliquer.
const pending = execSync("npx prisma migrate status 2>&1 || true", { encoding: "utf8" });
for (const name of readdirSync(new URL("../prisma/migrations", import.meta.url)).filter((n) => /^\d{14}_/.test(n)).sort()) {
  if (name > LAST_MANUAL) break;
  if (!pending.includes(name)) continue; // déjà enregistrée comme appliquée
  console.log(`déjà en place : ${name}`);
  execSync(`npx prisma migrate resolve --applied ${name}`, { stdio: "inherit" });
}
console.log("Terminé. Vérifie avec : npx prisma migrate status");
