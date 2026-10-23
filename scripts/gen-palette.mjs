// Génère src/app/palette.css à partir de la palette de Tailwind (node_modules/tailwindcss/theme.css), pour un rendu sobre :
//   - gris neutres (sans teinte bleue) ; accents (bleu, violet…) presque gris, couleurs de sens (vert, rouge, ambre) adoucies ;
//   - mode jour : blanc et gris clair ; mode nuit (html[data-theme="dark"]) : fond noir, cartes gris très sombre, teintes inversées.
// Toutes les classes existantes (bg-white, text-slate-900, bg-violet-600…) suivent sans toucher aux composants.
// Usage : node scripts/gen-palette.mjs  (à relancer seulement pour changer les réglages ci-dessous).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const theme = readFileSync(path.join(root, "node_modules/tailwindcss/theme.css"), "utf8");

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const NEUTRALS = new Set(["slate", "gray", "zinc", "neutral", "stone", "mauve", "olive", "mist", "taupe"]);

// Réglages (le seul endroit à toucher).
/** Clair : part de saturation gardée par nuance (les teintes pâles restent telles quelles). */
const LIGHT_CHROMA = { 300: 0.88, 400: 0.8, 500: 0.74, 600: 0.74, 700: 0.78, 800: 0.82, 900: 0.86, 950: 0.88 };
/** Part de saturation gardée par famille, dans les deux modes : accents presque gris, couleurs de sens adoucies, le reste entre les deux. */
const FAMILY_CHROMA = { blue: 0.5, indigo: 0.45, violet: 0.45, purple: 0.45, sky: 0.5, red: 0.8, rose: 0.7, amber: 0.75, orange: 0.7, yellow: 0.7, emerald: 0.75, green: 0.75 };
const DEFAULT_FAMILY_CHROMA = 0.6;
/** Les teintes pâles (fonds des pastilles) gardent un peu plus de couleur, pour rester distinctes. */
const familyChroma = (family, shade) => Math.min(1, (FAMILY_CHROMA[family] ?? DEFAULT_FAMILY_CHROMA) * (shade <= 200 ? 1.6 : 1));
/** Gris : presque sans teinte. */
const NEUTRAL_CHROMA = 0.12;
/** Nuit : luminosité de chaque nuance (inversée : 50 = surface teintée sombre, 950 = presque blanc). */
const DARK_L = { 50: 0.21, 100: 0.245, 200: 0.3, 300: 0.4, 400: 0.54, 500: 0.63, 600: 0.7, 700: 0.79, 800: 0.86, 900: 0.91, 950: 0.95 };
/** Nuit : neutres (gris) du plus sombre (50, juste au-dessus des cartes) au plus clair (950, texte). */
const DARK_NEUTRAL_L = { 50: 0.205, 100: 0.235, 200: 0.28, 300: 0.36, 400: 0.5, 500: 0.62, 600: 0.73, 700: 0.82, 800: 0.89, 900: 0.94, 950: 0.97 };
const DARK = {
  page: "oklch(0 0 0)", // noir
  bar: "oklch(0 0 0)", // barre du haut
  card: "oklch(0.17 0 0)", // remplace le blanc
  ink: "oklch(0.97 0 0)", // remplace le noir (bordures black/10, textes noirs)
  foreground: "oklch(0.93 0 0)",
};

const palette = {};
// Teinte « none » (gris purs) : 0.
for (const m of theme.matchAll(/--color-([a-z]+)-(\d+):\s*oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\)/g)) {
  const [, family, shade, l, c, h] = m;
  (palette[family] ??= {})[shade] = { l: Number(l) / 100, c: Number(c), h: h === "none" ? 0 : Number(h) };
}
const fmt = ({ l, c, h }) => `oklch(${(l * 100).toFixed(1)}% ${c.toFixed(4)} ${h.toFixed(2)})`;
const inv = (shade) => SHADES[SHADES.length - 1 - SHADES.indexOf(shade)];

const light = [];
const dark = [];
for (const [family, shades] of Object.entries(palette)) {
  for (const shade of SHADES) {
    const o = shades[shade];
    if (!o) continue;
    const neutral = NEUTRALS.has(family);
    const lc = { ...o, c: o.c * (neutral ? NEUTRAL_CHROMA : (LIGHT_CHROMA[shade] ?? 1) * familyChroma(family, shade)) };
    light.push(`  --color-${family}-${shade}: ${fmt(lc)};`);
    const from = shades[inv(shade)];
    const d = neutral
      ? { l: DARK_NEUTRAL_L[shade], c: from.c * NEUTRAL_CHROMA * 0.5, h: from.h }
      : { l: DARK_L[shade], c: Math.min(from.c * (shade <= 200 ? 0.5 : 0.6) * familyChroma(family, shade), 0.14), h: from.h };
    dark.push(`  --color-${family}-${shade}: ${fmt(d)};`);
  }
}

const css = `/* Généré par scripts/gen-palette.mjs : ne pas modifier à la main. */

/* Jour : gris neutres, couleurs atténuées. */
:root {
${light.join("\n")}
}

/* Nuit : fond noir, cartes gris très sombre, textes clairs, teintes inversées et atténuées. */
html[data-theme="dark"] {
  color-scheme: dark;
  --background: ${DARK.page};
  --foreground: ${DARK.foreground};
  --bar: ${DARK.bar};
  --color-white: ${DARK.card};
  --color-black: ${DARK.ink};
${dark.join("\n")}
}
`;
writeFileSync(path.join(root, "src/app/palette.css"), css);
console.log(`palette.css : ${Object.keys(palette).length} familles, ${light.length} nuances`);
