import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plusieurs serveurs de test en parallèle dans ce dossier (Next verrouille son dossier de travail) : chacun le sien.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    // Import de fichiers Excel / CSV par formulaire : 1 Mo par défaut, trop peu. Vercel plafonne de toute façon vers 4,5 Mo.
    serverActions: { bodySizeLimit: "4mb" },
    // Pas de cache de compilation sur disque : il garde les valeurs des variables d'environnement (secrets compris), que la recherche
    // de secrets de Netlify y trouve, ce qui fait échouer la construction. Chaque construction repart de zéro (un peu plus lente).
    turbopackFileSystemCacheForBuild: false,
  },
};

export default nextConfig;
