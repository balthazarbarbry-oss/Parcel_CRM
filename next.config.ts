import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plusieurs serveurs de test en parallèle dans ce dossier (Next verrouille son dossier de travail) : chacun le sien.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Import de fichiers Excel / CSV par formulaire : 1 Mo par défaut, trop peu. Vercel plafonne de toute façon vers 4,5 Mo.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
