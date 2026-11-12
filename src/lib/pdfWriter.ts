import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * Page A4 en Helvetica pour les PDF du CRM (compte rendu de la semaine, modèles) : texte coupé à la largeur, nouvelle page quand il
 * faut, pied de page numéroté. pdf-lib : rien à lire sur le disque, fonctionne tel quel sur Vercel.
 */
export const PAGE: [number, number] = [595.28, 841.89];
export const M = 44;
export const W = PAGE[0] - 2 * M;
export const INK = rgb(0.11, 0.11, 0.12);
export const MUTED = rgb(0.43, 0.43, 0.45);
export const LINE = rgb(0.87, 0.87, 0.89);
export const SOFT = rgb(0.96, 0.96, 0.97);

export type PdfWriter = Awaited<ReturnType<typeof pdfWriter>>;

export async function pdfWriter(title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor("Parcel CRM");
  doc.setLanguage("fr-FR");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica (WinAnsi) n'a pas tous les caractères : espaces fines et flèches remplacées, le reste (emoji…) retiré.
  const allowed = new Set(font.getCharacterSet());
  const clean = (s: string | number) =>
    [...String(s).replace(/[  ]/g, " ").replace(/→/g, "->").replace(/≥/g, ">=")].filter((ch) => allowed.has(ch.codePointAt(0)!)).join("");

  const w = {
    doc,
    font,
    bold,
    clean,
    page: doc.addPage(PAGE) as PDFPage,
    y: PAGE[1] - M,
    /** Nouvelle page s'il ne reste pas la hauteur h. */
    ensure(h: number) {
      if (w.y - h < M + 16) {
        w.page = doc.addPage(PAGE);
        w.y = PAGE[1] - M;
      }
    },
    newPage() {
      w.page = doc.addPage(PAGE);
      w.y = PAGE[1] - M;
    },
    wrap(text: string, f: PDFFont, size: number, max: number) {
      const lines: string[] = [];
      // Retours à la ligne gardés (clean les retirerait : « \n » n'est pas un caractère de la police).
      for (const para of text.split("\n").map(clean)) {
        let line = "";
        for (const word of para.split(" ")) {
          const next = line ? `${line} ${word}` : word;
          if (f.widthOfTextAtSize(next, size) <= max || !line) line = next;
          else {
            lines.push(line);
            line = word;
          }
        }
        lines.push(line);
      }
      return lines;
    },
    /** Une ligne coupée avec « … » si elle déborde (cellules de tableau). */
    fit(text: string | number, f: PDFFont, size: number, max: number) {
      let s = clean(text);
      if (f.widthOfTextAtSize(s, size) <= max) return s;
      while (s && f.widthOfTextAtSize(`${s}…`, size) > max) s = s.slice(0, -1);
      return `${s}…`;
    },
    write(text: string, o: { size?: number; f?: PDFFont; color?: typeof INK; x?: number; max?: number; gap?: number } = {}) {
      const size = o.size ?? 10;
      for (const line of w.wrap(text, o.f ?? font, size, o.max ?? W - (o.x ?? 0))) {
        w.ensure(size + (o.gap ?? 4));
        w.page.drawText(line, { x: M + (o.x ?? 0), y: w.y - size, size, font: o.f ?? font, color: o.color ?? INK });
        w.y -= size + (o.gap ?? 4);
      }
    },
    heading(text: string, size: number, space = 14) {
      w.ensure(size + space + 30);
      w.y -= space;
      w.write(text, { size, f: bold });
      w.y -= 2;
    },
    /** Pied de page sur chaque page (« … · 2/5 »), puis le fichier. */
    save(footer: string) {
      const pages = doc.getPages();
      pages.forEach((p, i) => p.drawText(clean(`${footer} · ${i + 1}/${pages.length}`), { x: M, y: M - 18, size: 7.5, font, color: MUTED }));
      return doc.save();
    },
  };
  return w;
}
