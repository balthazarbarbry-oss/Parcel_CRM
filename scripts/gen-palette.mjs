// Génère src/app/palette.css à partir de la palette de Tailwind (node_modules/tailwindcss/theme.css) :
//   - mode clair : couleurs vives adoucies (moins de saturation sur les teintes moyennes et foncées), mêmes teintes partout ;
//   - mode nuit (html[data-theme="dark"]) : surfaces sombres, textes clairs, teintes inversées et adoucies ;
//   - .keep-light : la barre du haut (déjà sombre) garde la palette claire en mode nuit.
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
/** Nuit : luminosité de chaque nuance (inversée : 50 = surface teintée sombre, 950 = presque blanc). */
const DARK_L = { 50: 0.25, 100: 0.29, 200: 0.35, 300: 0.45, 400: 0.56, 500: 0.64, 600: 0.7, 700: 0.79, 800: 0.86, 900: 0.91, 950: 0.95 };
/** Nuit : neutres (gris) du plus sombre (50, juste au-dessus des cartes) au plus clair (950, texte). */
const DARK_NEUTRAL_L = { 50: 0.235, 100: 0.27, 200: 0.32, 300: 0.4, 400: 0.55, 500: 0.66, 600: 0.76, 700: 0.84, 800: 0.9, 900: 0.94, 950: 0.97 };
const DARK = {
  page: "oklch(0.165 0.014 262)",
  card: "oklch(0.205 0.016 262)", // remplace le blanc
  ink: "oklch(0.97 0.004 262)", // remplace le noir (bordures black/10, textes noirs)
  foreground: "oklch(0.93 0.008 262)",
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
    const lc = neutral ? o : { ...o, c: o.c * (LIGHT_CHROMA[shade] ?? 1) };
    light.push(`  --color-${family}-${shade}: ${fmt(lc)};`);
    const from = shades[inv(shade)];
    const d = neutral
      ? { l: DARK_NEUTRAL_L[shade], c: Math.min(from.c, 0.03), h: from.h }
      : { l: DARK_L[shade], c: Math.min(from.c * (shade <= 200 ? 0.5 : 0.6), 0.16), h: from.h };
    dark.push(`  --color-${family}-${shade}: ${fmt(d)};`);
  }
}

const css = `/* Généré par scripts/gen-palette.mjs : ne pas modifier à la main. */

/* Clair : mêmes teintes, en moins vif. */
:root,
.keep-light {
${light.join("\n")}
}
.keep-light {
  --color-white: #fff;
  --color-black: #000;
}

/* Mode nuit : surfaces sombres, textes clairs, teintes inversées et adoucies. */
html[data-theme="dark"] {
  color-scheme: dark;
  --background: ${DARK.page};
  --foreground: ${DARK.foreground};
  --color-white: ${DARK.card};
  --color-black: ${DARK.ink};
${dark.join("\n")}
}
/* La barre du haut est sombre dans les deux modes : elle garde la palette claire. */
html[data-theme="dark"] .keep-light {
${light.join("\n")}
  --color-white: #fff;
  --color-black: #000;
}
/* Ce qui s'ouvre depuis la barre (notifications, raccourcis) suit de nouveau le thème de la page. */
html[data-theme="dark"] .keep-light .use-theme {
  --color-white: ${DARK.card};
  --color-black: ${DARK.ink};
${dark.join("\n")}
}
`;
writeFileSync(path.join(root, "src/app/palette.css"), css);
console.log(`palette.css : ${Object.keys(palette).length} familles, ${light.length} nuances`);
