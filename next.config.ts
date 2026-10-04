import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plusieurs serveurs de test en parallèle dans ce dossier (Next verrouille son dossier de travail) : chacun le sien.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
