import { rgb, type PDFFont } from "pdf-lib";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { SECTION_TITLES, reportTitle, type Block, type ReportExtras, type WeekReport } from "@/lib/weekReport";
import { INK, LINE, M, MUTED, SOFT, W, pdfWriter } from "@/lib/pdfWriter";

/**
 * PDF du compte rendu de la semaine (A4, Helvetica) : mêmes blocs que la page (chiffres, tableaux, listes), puis les notes écrites à la main
 * et la liste d'améliorations.
 */
const UP = rgb(0.02, 0.47, 0.34);
const DOWN = rgb(0.73, 0.11, 0.11);

export async function reportPdf(r: WeekReport, extras: ReportExtras): Promise<Uint8Array> {
  const title = reportTitle(r.start, r.end);
  const w = await pdfWriter(title);
  const { font, bold, clean, fit, write, heading, ensure } = w;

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
          w.page.drawRectangle({ x, y: w.y - ch, width: cw, height: ch, color: SOFT });
          w.page.drawText(clean(k.value), { x: x + 8, y: w.y - 20, size: 15, font: bold, color: INK });
          if (k.before !== undefined && typeof k.value === "number" && k.value !== k.before) {
            const d = k.value - k.before;
            const t = `${d > 0 ? "+" : ""}${d}`;
            w.page.drawText(t, { x: x + cw - 8 - font.widthOfTextAtSize(t, 8), y: w.y - 18, size: 8, font, color: d > 0 ? UP : DOWN });
          }
          w.page.drawText(fit(k.label, font, 7.5, cw - 16), { x: x + 8, y: w.y - 34, size: 7.5, font, color: MUTED });
        });
        w.y -= ch + gap;
      }
      return;
    }
    ensure(40);
    w.y -= 6;
    write(b.title, { size: 10.5, f: bold });
    if (b.kind === "bullets") {
      if (!b.items.length) return write(b.empty, { color: MUTED, size: 9 });
      for (const item of b.items) {
        ensure(14);
        w.page.drawText("•", { x: M + 2, y: w.y - 9.5, size: 9.5, font, color: MUTED });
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
      cells.forEach((c, i) => w.page.drawText(fit(c, f, 8.5, widths[i]), { x: M + xs[i], y: w.y - 10, size: 8.5, font: f, color }));
      w.y -= 14;
      w.page.drawLine({ start: { x: M, y: w.y + 2 }, end: { x: M + W, y: w.y + 2 }, thickness: 0.5, color: LINE });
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

  return w.save(`Parcel CRM · ${title}`);
}
