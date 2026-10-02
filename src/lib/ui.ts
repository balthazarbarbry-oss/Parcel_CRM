/**
 * Règles visuelles communes du CRM : une seule source pour que toutes les pages se ressemblent.
 * - un bleu marine (Parcel) pour l'action principale, du gris pour la structure, la couleur seulement quand elle a un sens ;
 * - trois arrondis : 8 px (boutons, champs), 12 px (cartes), cercle (pastilles) ;
 * - cinq tailles de texte : 12, 14, 16, 20, 24 px, rien en dessous de 12 px.
 */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  // Une seule action principale par écran.
  primary: "bg-blue-950 text-white shadow-sm shadow-blue-950/20 hover:bg-blue-900",
  secondary: "bg-white text-slate-800 shadow-sm ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:ring-slate-300",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  // Réservé aux suppressions.
  danger: "text-red-700 hover:bg-red-50",
};
const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-sm",
  md: "h-9 gap-2 px-4 text-sm",
  lg: "h-11 gap-2 px-5 text-base",
};

/** Classes d'un bouton (ou d'un lien qui en a l'air). */
export const btn = (variant: ButtonVariant = "secondary", size: ButtonSize = "md") =>
  `inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition-colors disabled:opacity-50 ${BUTTON_VARIANT[variant]} ${BUTTON_SIZE[size]}`;

/** Bouton carré avec une seule icône (libellé en infobulle et pour les lecteurs d'écran). */
export const iconBtn = (tone: "neutral" | "success" | "warning" | "danger" = "neutral") =>
  `inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-inset ring-slate-200 transition-colors disabled:opacity-40 ${
    tone === "success"
      ? "text-emerald-600 hover:bg-emerald-50 hover:ring-emerald-300"
      : tone === "warning"
        ? "text-amber-600 hover:bg-amber-50 hover:ring-amber-300"
        : tone === "danger"
          ? "text-red-600 hover:bg-red-50 hover:ring-red-300"
          : "text-slate-600 hover:bg-slate-50 hover:ring-slate-300"
  }`;

/** Carte posée dans la page : bordure fine et ombre très légère (les ombres marquées sont réservées à ce qui flotte : menus, pop-ups). */
export const card = "rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]";

/** Champ de saisie et liste déroulante. */
export const field =
  "h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20";
export const textarea =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20";

export const pageTitle = "text-2xl font-semibold tracking-tight text-slate-900";
export const sectionTitle = "text-base font-semibold text-slate-900";
/** Petit intitulé au-dessus d'un champ ou d'un groupe de filtres. */
export const fieldLabel = "text-xs font-semibold uppercase tracking-wide text-slate-500";

/** Pastille (statut, étiquette) : hauteur fixe, texte 12 px. */
export const pill = "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold";

/** Largeur des pages « outils » (Entreprises, Prospecter, Clients, Tri, Calendrier) : 1 440 px au plus, centrées. */
export const toolPageOuter = "mx-[calc(50%-50vw)] px-4 sm:px-6";
export const toolPageInner = "mx-auto w-full max-w-[1440px]";
