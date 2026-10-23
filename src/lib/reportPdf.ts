import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { SECTION_TITLES, reportTitle, type Block, type ReportExtras, type WeekReport } from "@/lib/weekReport";

/**
 * PDF du compte rendu de la semaine (A4, Helvetica) : mêmes blocs que la page (chiffres, tableaux, listes), puis les notes écrites à la main
 * et la liste d'améliorations. pdf-lib : rien à lire sur le disque, fonctionne tel quel sur Vercel.
 */
const PAGE: [number, number] = [595.28, 841.89];
const M = 44;
const W = PAGE[0] - 2 * M;
const INK = rgb(0.11, 0.11, 0.12);
const MUTED = rgb(0.43, 0.43, 0.45);
const LINE = rgb(0.87, 0.87, 0.89);
const SOFT = rgb(0.96, 0.96, 0.97);
const UP = rgb(0.02, 0.47, 0.34);
const DOWN = rgb(0.73, 0.11, 0.11);

export async function reportPdf(r: WeekReport, extras: ReportExtras): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const title = reportTitle(r.start, r.end);
  doc.setTitle(title);
  doc.setAuthor("Parcel CRM");
  doc.setLanguage("fr-FR");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica (WinAnsi) n'a pas tous les caractères : espaces fines et flèches remplacées, le reste (emoji…) retiré.
  const allowed = new Set(font.getCharacterSet());
  const clean = (s: string | number) =>
    [...String(s).replace(/[  ]/g, " ").replace(/→/g, "->").replace(/≥/g, ">=")].filter((ch) => allowed.has(ch.codePointAt(0)!)).join("");

  let page: PDFPage = doc.addPage(PAGE);
  let y = PAGE[1] - M;
  const ensure = (h: number) => {
    if (y - h < M + 16) {
      page = doc.addPage(PAGE);
      y = PAGE[1] - M;
    }
  };
  const wrap = (text: string, f: PDFFont, size: number, max: number) => {
    const lines: string[] = [];
    for (const para of clean(text).split("\n")) {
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
  };
  /** Une ligne coupée avec « … » si elle déborde (cellules de tableau). */
  const fit = (text: string | number, f: PDFFont, size: number, max: number) => {
    let s = clean(text);
    if (f.widthOfTextAtSize(s, size) <= max) return s;
    while (s && f.widthOfTextAtSize(`${s}…`, size) > max) s = s.slice(0, -1);
    return `${s}…`;
  };
  const write = (text: string, o: { size?: number; f?: PDFFont; color?: typeof INK; x?: number; max?: number; gap?: number } = {}) => {
    const size = o.size ?? 10;
    for (const line of wrap(text, o.f ?? font, size, o.max ?? W - (o.x ?? 0))) {
      ensure(size + (o.gap ?? 4));
      page.drawText(line, { x: M + (o.x ?? 0), y: y - size, size, font: o.f ?? font, color: o.color ?? INK });
      y -= size + (o.gap ?? 4);
    }
  };
  const heading = (text: string, size: number, space = 14) => {
    ensure(size + space + 30);
    y -= space;
    write(text, { size, f: bold });
    y -= 2;
  };

  function block(b: Block) {
    if (b.kind === "kpis") {
      const cols = 4;
      const gap = 6;
      const cw = (W - gap * (cols - 1)) / cols;
      const ch = 46;
      for (let i = 0; i < b.items.length; i += cols) {
        ensure(ch + gap);
        b.items.slice(i, i + cols).forEach((k, j) => {
          const x = M + j * (cw + gap);
          page.drawRectangle({ x, y: y - ch, width: cw, height: ch, color: SOFT });
          page.drawText(clean(k.value), { x: x + 8, y: y - 20, size: 15, font: bold, color: INK });
          if (k.before !== undefined && typeof k.value === "number" && k.value !== k.before) {
            const d = k.value - k.before;
            const t = `${d > 0 ? "+" : ""}${d}`;
            page.drawText(t, { x: x + cw - 8 - font.widthOfTextAtSize(t, 8), y: y - 18, size: 8, font, color: d > 0 ? UP : DOWN });
          }
          page.drawText(fit(k.label, font, 7.5, cw - 16), { x: x + 8, y: y - 34, size: 7.5, font, color: MUTED });
        });
        y -= ch + gap;
      }
      return;
    }
    ensure(40);
    y -= 6;
    write(b.title, { size: 10.5, f: bold });
    if (b.kind === "bullets") {
      if (!b.items.length) return write(b.empty, { color: MUTED, size: 9 });
      for (const item of b.items) {
        ensure(14);
        page.drawText("•", { x: M + 2, y: y - 9.5, size: 9.5, font, color: MUTED });
        write(item, { size: 9.5, x: 12 });
      }
      return;
    }
    if (!b.rows.length) return write(b.empty, { color: MUTED, size: 9 });
    // Première colonne plus large (noms), les autres égales.
    const first = b.head.length > 6 ? W * 0.16 : b.head.length > 2 ? Math.max(W * 0.3, W / b.head.length) : W * 0.6;
    const other = (W - first) / Math.max(1, b.head.length - 1);
    const xs = b.head.map((_, i) => (i === 0 ? 0 : first + (i - 1) * other));
    const widths = b.head.map((_, i) => (i === 0 ? first : other) - 6);
    const row = (cells: (string | number)[], f: PDFFont, color: typeof INK) => {
      ensure(15);
      cells.forEach((c, i) => page.drawText(fit(c, f, 8.5, widths[i]), { x: M + xs[i], y: y - 10, size: 8.5, font: f, color }));
      y -= 14;
      page.drawLine({ start: { x: M, y: y + 2 }, end: { x: M + W, y: y + 2 }, thickness: 0.5, color: LINE });
    };
    row(b.head, bold, MUTED);
    for (const r of b.rows) row(r, font, INK);
  }

  // En-tête.
  write("PARCEL CRM", { size: 8, f: bold, color: MUTED });
  write(title, { size: 18, f: bold, gap: 6 });
  write(`Édité le ${format(new Date(), "d MMMM yyyy 'à' HH:mm", { locale: fr })}`, { size: 9, color: MUTED });

  for (const s of r.sections) {
    heading(s.title, 15, 18);
    s.blocks.forEach(block);
    const note = extras.notes[s.id]?.trim();
    if (note) block({ kind: "bullets", title: `Notes — ${s.title}`, items: note.split("\n").filter((l) => l.trim()), empty: "" });
  }
  heading("Améliorations", 15, 18);
  block({ kind: "bullets", title: "Liste d'améliorations", items: extras.improvements.map((i) => i.text), empty: "Aucune amélioration notée." });
  block({ kind: "bullets", title: "Pistes proposées d'après les chiffres", items: r.suggestions, empty: "Rien à signaler." });
  const general = extras.notes.general?.trim();
  if (general) {
    heading(SECTION_TITLES.general, 15, 18);
    write(general, { size: 9.5 });
  }

  // Pied de page : titre et numéro de page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const foot = clean(`Parcel CRM · ${title} · ${i + 1}/${pages.length}`);
    p.drawText(foot, { x: M, y: M - 18, size: 7.5, font, color: MUTED });
  });
  return doc.save();
}
