@AGENTS.md

## Base de données : ne jamais viser la production par erreur

`.env` vise la base **de test** (localhost:54329) : une commande Prisma ou un script lancé par erreur ne touche pas la production.
Les adresses de **production** (Supabase) sont dans `.env.production-db`, que rien ne charge tout seul ; seul
`sh scripts/with-prod-db.sh <commande>` les utilise, après avoir demandé de taper « PROD ». Ne jamais le lancer sans demande explicite.
Par sécurité, les commandes Prisma locales passent quand même les deux adresses de test :
`DATABASE_URL=postgresql://postgres:postgres@localhost:54329/crm_test DIRECT_URL=postgresql://postgres:postgres@localhost:54329/crm_test npx prisma …`
La production ne reçoit ses migrations que par le déploiement (`vercel-build` : `prisma migrate deploy`).
