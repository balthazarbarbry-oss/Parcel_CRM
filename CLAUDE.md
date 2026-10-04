@AGENTS.md

## Base de données : ne jamais viser la production par erreur

`.env` contient les adresses de la base **de production** (Supabase). La CLI Prisma le lit tout seul, et `prisma db execute` / `migrate` utilisent `DIRECT_URL`.
Toute commande Prisma ou script lancé en local passe donc **les deux** adresses de la base de test, explicitement :
`DATABASE_URL=postgresql://postgres:postgres@localhost:54329/crm_test DIRECT_URL=postgresql://postgres:postgres@localhost:54329/crm_test npx prisma …`
La production ne reçoit ses migrations que par le déploiement (`vercel-build` : `prisma migrate deploy`).
