@AGENTS.md

## Base de données : ne jamais viser la production par erreur

`.env` vise la base **de test** (localhost:54329) : une commande Prisma ou un script lancé par erreur ne touche pas la production.
Les adresses de **production** (Supabase) sont dans `.env.production-db`, que rien ne charge tout seul ; seul
`sh scripts/with-prod-db.sh <commande>` les utilise, après avoir demandé de taper « PROD ». Ne jamais le lancer sans demande explicite.
Par sécurité, les commandes Prisma locales passent quand même les deux adresses de test :
`DATABASE_URL=postgresql://postgres:postgres@localhost:54329/crm_test DIRECT_URL=postgresql://postgres:postgres@localhost:54329/crm_test npx prisma …`
La production ne reçoit ses migrations que par le déploiement (`vercel-build` : `prisma migrate deploy`).

## Charte visuelle (verre et lumière orange)

- **Deux couches.** Le cadre (barre d'icônes, barre du haut, panneau, menus, fenêtres) est en vrai verre flouté ; le contenu (cartes
  `bg-white rounded-*`, encadrés `bg-*-50`) est en verre léger sans flou. Tout est réglé dans `globals.css` et `palette.css` : ne pas
  poser de `backdrop-blur` sur une carte de contenu. Les teintes pâles `bg-*-50` sont translucides (pleines dans `.absolute`, `.fixed`,
  `.sticky`, et avec « Réduire la transparence » ou « Augmenter le contraste ») ; pour un aplat, régler `GLASS_TINT` dans
  `scripts/gen-palette.mjs` puis le relancer, jamais `palette.css` à la main.
- **Accent unique** : `bg-brand text-on-brand hover:bg-brand-strong` (noir le jour, blanc la nuit) pour le bouton principal, l'onglet ou
  le filtre actif (`FILTER_ACTIVE`). Un seul bouton plein par barre : les autres en verre (`bg-white ring-1 ring-slate-300`), icône colorée.
  Pas de bleu marine (`blue-950`/`blue-900`) ni d'aplat dégradé sombre : la nuit, la palette s'inverse et ils deviennent des dalles claires.
- **Braise** (signature) : `from-orange-500 to-amber-400` pour ce qui avance aujourd'hui (progression, barre de chargement) et
  `.ember-glow` pour le bandeau de la journée. Pas ailleurs.
- **Couleurs de sens, une par rôle** : canaux (appel violet, mail rouge, LinkedIn `sky`, WhatsApp vert) en pastille, icône ou
  bouton du canal principal ; statuts en verre teinté (vert réussite, rouge refus/danger, ambre attention) ; bleu pour les liens et
  les messages d'information. En-têtes de section : fond `bg-slate-50` et pastille de couleur, pas de bandeau plein.
