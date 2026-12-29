import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import bitterBoldUrl from "../assets/fonts/bitter-700.ttf?inline";
import splineRegularUrl from "../assets/fonts/spline-sans-400.ttf?inline";
import splineBoldUrl from "../assets/fonts/spline-sans-700.ttf?inline";

// Cool "engineer's sizing sheet" palette, matching the app tokens in index.css.
const INK: [number, number, number] = [11, 31, 36];
const TEXT: [number, number, number] = [20, 42, 48];
const MUTED: [number, number, number] = [78, 99, 105];
const ON_DARK: [number, number, number] = [255, 255, 255];
const ON_DARK_MUTED: [number, number, number] = [195, 210, 213];
const SURFACE_2: [number, number, number] = [246, 249, 250];
const LINE: [number, number, number] = [211, 223, 225];
const CONTROL: [number, number, number] = [111, 134, 140];
const ACCENT: [number, number, number] = [201, 240, 61];
const ACTION: [number, number, number] = [11, 79, 86];

const TONES = {
  good: { fill: [231, 244, 238], line: [15, 94, 72], text: [15, 94, 72] },
  warn: { fill: [251, 242, 224], line: [138, 90, 0], text: [107, 70, 0] },
  danger: { fill: [251, 234, 234], line: [161, 38, 38], text: [161, 38, 38] },
  neutral: { fill: SURFACE_2, line: LINE, text: TEXT },
} as const;

export type CalloutTone = keyof typeof TONES;

export const PDF_MARGIN = 16;
// Space kept clear at the bottom of every page for the footer notes and page number.
const PAGE_BOTTOM = 32;

const toBase64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

export function naira(value: number): string {
  // Spline Sans ships without the naira glyph, so PDFs use the ISO code.
  return `NGN ${Math.round(value).toLocaleString()}`;
}

export function createBrandDoc(orientation: "p" | "l" = "p"): jsPDF {
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4" });
  doc.addFileToVFS("bitter-700.ttf", toBase64(bitterBoldUrl));
  doc.addFont("bitter-700.ttf", "Bitter", "bold");
  doc.addFileToVFS("spline-sans-400.ttf", toBase64(splineRegularUrl));
  doc.addFont("spline-sans-400.ttf", "SplineSans", "normal");
  doc.addFileToVFS("spline-sans-700.ttf", toBase64(splineBoldUrl));
  doc.addFont("spline-sans-700.ttf", "SplineSans", "bold");
  doc.setFont("SplineSans", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT);
  doc.setProperties({ creator: "SolarSizer Pro" });
  return doc;
}

const pageW = (doc: jsPDF) => doc.internal.pageSize.getWidth();
const pageH = (doc: jsPDF) => doc.internal.pageSize.getHeight();

function drawSunMark(doc: jsPDF, cx: number, cy: number, r: number) {
  doc.setFillColor(...ACCENT);
  doc.circle(cx, cy, r, "F");
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.55);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i;
    doc.line(
      cx + Math.cos(a) * r * 1.45,
      cy + Math.sin(a) * r * 1.45,
      cx + Math.cos(a) * r * 2.15,
      cy + Math.sin(a) * r * 2.15,
    );
  }
  doc.setLineWidth(0.2);
}

export interface CoverOptions {
  title: string;
  subtitle?: string;
  meta?: string[];
}

/** Draws the ink cover band and returns the y position where content starts. */
export function drawCover(doc: jsPDF, opts: CoverOptions): number {
  const pw = pageW(doc);
  const meta = opts.meta ?? [];
  const titleSize = pw > 250 ? 19 : 21;
  const titleMaxW = pw - PDF_MARGIN * 2 - (meta.length ? 68 : 0);

  doc.setFont("Bitter", "bold");
  doc.setFontSize(titleSize);
  const titleLines = doc.splitTextToSize(opts.title, titleMaxW) as string[];

  let subLines: string[] = [];
  if (opts.subtitle) {
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(9.5);
    subLines = doc.splitTextToSize(opts.subtitle, pw - PDF_MARGIN * 2 - 8) as string[];
  }

  const titleTop = 26;
  const titleLineH = 8.8;
  const lastTitleBaseline = titleTop + (titleLines.length - 1) * titleLineH;
  const subFirstBaseline = lastTitleBaseline + 7.2;
  const lastSubBaseline = subFirstBaseline + (subLines.length ? (subLines.length - 1) * 4.6 : 0);
  const contentBottom = subLines.length ? lastSubBaseline : lastTitleBaseline;
  const bandH = contentBottom + 6.2 + 1.4;

  doc.setFillColor(...INK);
  doc.rect(0, 0, pw, bandH, "F");

  drawSunMark(doc, PDF_MARGIN + 2.4, 11.4, 2.3);
  doc.setFont("Bitter", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...ON_DARK);
  doc.text("SolarSizer Pro", PDF_MARGIN + 8, 13.1);

  if (meta.length) {
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...ON_DARK_MUTED);
    meta.forEach((m, i) => doc.text(m, pw - PDF_MARGIN, 9.6 + i * 4.7, { align: "right" }));
  }

  doc.setFont("Bitter", "bold");
  doc.setFontSize(titleSize);
  doc.setTextColor(...ON_DARK);
  titleLines.forEach((line, i) => doc.text(line, PDF_MARGIN, titleTop + i * titleLineH));

  if (subLines.length) {
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...ON_DARK_MUTED);
    subLines.forEach((line, i) => doc.text(line, PDF_MARGIN, subFirstBaseline + i * 4.6));
  }

  doc.setFillColor(...ACCENT);
  doc.rect(0, bandH - 1.4, pw, 1.4, "F");
  return bandH + 9;
}

/** Smaller ink strip used at the top of continuation pages. */
export function drawContinuationHeader(doc: jsPDF, title: string): number {
  const pw = pageW(doc);
  doc.setFillColor(...INK);
  doc.rect(0, 0, pw, 15, "F");
  drawSunMark(doc, PDF_MARGIN + 1.9, 7.2, 1.7);
  doc.setFont("Bitter", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...ON_DARK);
  doc.text("SolarSizer Pro", PDF_MARGIN + 6.4, 8.6);
  doc.setFont("SplineSans", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...ON_DARK_MUTED);
  doc.text(title, pw - PDF_MARGIN, 8.6, { align: "right", maxWidth: pw * 0.5 });
  doc.setFillColor(...ACCENT);
  doc.rect(0, 13.8, pw, 1.2, "F");
  doc.setTextColor(...TEXT);
  return 24;
}

export function ensureSpace(doc: jsPDF, y: number, needed: number, continuationTitle?: string): number {
  if (y + needed <= pageH(doc) - PAGE_BOTTOM) return y;
  doc.addPage();
  return continuationTitle ? drawContinuationHeader(doc, continuationTitle) : 22;
}

/** Section heading in Bitter with a thin rule; returns the y position below it. */
export function sectionHeading(doc: jsPDF, title: string, y: number, note?: string): number {
  const pw = pageW(doc);
  doc.setFont("Bitter", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(...INK);
  doc.text(title, PDF_MARGIN, y + 4.4);
  if (note) {
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(note, pw - PDF_MARGIN, y + 4.4, { align: "right" });
  }
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.25);
  doc.line(PDF_MARGIN, y + 7, pw - PDF_MARGIN, y + 7);
  doc.setLineWidth(0.2);
  doc.setTextColor(...TEXT);
  return y + 12;
}

export function bodyText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: { size?: number; color?: [number, number, number]; bold?: boolean; lineHeight?: number; continuationTitle?: string } = {},
): number {
  const size = opts.size ?? 9;
  const lh = opts.lineHeight ?? size * 0.48;
  doc.setFont("SplineSans", opts.bold ? "bold" : "normal");
  doc.setFontSize(size);
  doc.setTextColor(...(opts.color ?? TEXT));
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  let cursor = y;
  for (const line of lines) {
    if (cursor + lh > pageH(doc) - PAGE_BOTTOM) {
      doc.addPage();
      cursor = opts.continuationTitle ? drawContinuationHeader(doc, opts.continuationTitle) : 22;
      doc.setFont("SplineSans", opts.bold ? "bold" : "normal");
      doc.setFontSize(size);
      doc.setTextColor(...(opts.color ?? TEXT));
    }
    doc.text(line, x, cursor);
    cursor += lh;
  }
  return cursor;
}

type TableOptions = Parameters<typeof autoTable>[1];

/** AutoTable with the house table styling applied. */
export function brandTable(doc: jsPDF, options: TableOptions): number {
  const opts = options ?? {};
  autoTable(doc, {
    theme: "striped",
    margin: { left: PDF_MARGIN, right: PDF_MARGIN, top: 16, bottom: PAGE_BOTTOM },
    ...opts,
    styles: {
      font: "SplineSans",
      fontStyle: "normal",
      fontSize: 8.5,
      cellPadding: 2.6,
      textColor: TEXT,
      lineColor: LINE,
      lineWidth: 0.15,
      overflow: "linebreak",
      ...(opts.styles ?? {}),
    },
    headStyles: {
      font: "SplineSans",
      fontStyle: "bold",
      fillColor: ACTION,
      textColor: [255, 255, 255],
      lineColor: ACTION,
      lineWidth: 0.15,
      ...(opts.headStyles ?? {}),
    },
    footStyles: {
      font: "SplineSans",
      fontStyle: "bold",
      fillColor: INK,
      textColor: [255, 255, 255],
      lineColor: INK,
      ...(opts.footStyles ?? {}),
    },
    alternateRowStyles: { fillColor: SURFACE_2, ...(opts.alternateRowStyles ?? {}) },
  });
  const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  return last?.finalY ?? 0;
}

export function statCards(
  doc: jsPDF,
  items: { label: string; value: string; note?: string }[],
  y: number,
  continuationTitle?: string,
): number {
  y = ensureSpace(doc, y, 24, continuationTitle);
  const pw = pageW(doc);
  const gap = 4;
  const contentW = pw - PDF_MARGIN * 2;
  const cardW = (contentW - gap * (items.length - 1)) / items.length;
  const h = 19;
  items.forEach((item, i) => {
    const x = PDF_MARGIN + i * (cardW + gap);
    doc.setFillColor(...SURFACE_2);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, cardW, h, 2.2, 2.2, "FD");
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...MUTED);
    doc.text(item.label, x + 4, y + 6);
    doc.setFont("Bitter", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(item.value, x + 4, y + 13.4);
    if (item.note) {
      doc.setFont("SplineSans", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      doc.text(item.note, x + 4, y + 17);
    }
  });
  doc.setLineWidth(0.2);
  doc.setTextColor(...TEXT);
  return y + h + 6;
}

export function callout(
  doc: jsPDF,
  opts: { title: string; body: string; tone?: CalloutTone },
  y: number,
  continuationTitle?: string,
): number {
  const tone = TONES[opts.tone ?? "neutral"];
  const pw = pageW(doc);
  const innerW = pw - PDF_MARGIN * 2 - 12;
  doc.setFont("SplineSans", "normal");
  doc.setFontSize(8.8);
  const lines = doc.splitTextToSize(opts.body, innerW) as string[];
  const h = 12 + lines.length * 4.4 + 3.2;
  y = ensureSpace(doc, y, h + 4, continuationTitle);
  doc.setFillColor(...(tone.fill as [number, number, number]));
  doc.setDrawColor(...(tone.line as [number, number, number]));
  doc.setLineWidth(0.25);
  doc.roundedRect(PDF_MARGIN, y, pw - PDF_MARGIN * 2, h, 2.4, 2.4, "FD");
  doc.setFont("SplineSans", "bold");
  doc.setFontSize(9.4);
  doc.setTextColor(...(tone.text as [number, number, number]));
  doc.text(opts.title, PDF_MARGIN + 6, y + 6.6);
  doc.setFont("SplineSans", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor(...TEXT);
  lines.forEach((line, i) => doc.text(line, PDF_MARGIN + 6, y + 11.6 + i * 4.4));
  doc.setLineWidth(0.2);
  return y + h + 6;
}

/** 24-hour load chart drawn with vector rects, used on the usage profile. */
export function loadBarChart(
  doc: jsPDF,
  values: number[],
  y: number,
  opts: { height?: number; continuationTitle?: string } = {},
): number {
  const chartH = opts.height ?? 34;
  y = ensureSpace(doc, y, chartH + 10, opts.continuationTitle);
  const pw = pageW(doc);
  const x = PDF_MARGIN;
  const w = pw - PDF_MARGIN * 2;
  const labelSpace = 5;
  const plotH = chartH - labelSpace;
  const baseY = y + plotH;
  const max = Math.max(...values, 1);

  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.15);
  for (let g = 1; g <= 3; g++) {
    const gy = baseY - (plotH * g) / 3;
    doc.line(x, gy, x + w, gy);
  }
  doc.setDrawColor(...CONTROL);
  doc.setLineWidth(0.3);
  doc.line(x, baseY, x + w, baseY);

  const step = w / values.length;
  const barW = step * 0.62;
  values.forEach((value, i) => {
    const ratio = value / max;
    const barH = Math.max(0.8, ratio * (plotH - 1));
    const peak = ratio >= 0.8;
    doc.setFillColor(...(peak ? ACTION : CONTROL));
    doc.rect(x + i * step + (step - barW) / 2, baseY - barH, barW, barH, "F");
  });

  doc.setFont("SplineSans", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  const marks: [number, string, "left" | "center" | "right"][] = [
    [0, "12 am", "left"],
    [6, "6 am", "center"],
    [12, "12 pm", "center"],
    [18, "6 pm", "center"],
    [23, "12 am", "right"],
  ];
  marks.forEach(([i, label, align]) => {
    const px = align === "left" ? x : align === "right" ? x + w : x + (i + 0.5) * step;
    doc.text(label, px, baseY + 4.2, { align });
  });

  doc.setLineWidth(0.2);
  doc.setTextColor(...TEXT);
  return y + chartH + 4;
}

/** Adds the shared footer (optional notes, brand line, page numbers) to every page and saves. */
export function saveBrandPdf(doc: jsPDF, fileName: string, opts: { notes?: string[] } = {}) {
  const total = doc.getNumberOfPages();
  const notes = (opts.notes ?? []).filter(Boolean);
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    const pw = pageW(doc);
    const ph = pageH(doc);
    const ruleY = ph - 15;
    if (notes.length) {
      doc.setFont("SplineSans", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      notes.slice(0, 2).forEach((line, idx) => {
        const textLines = doc.splitTextToSize(line, pw - PDF_MARGIN * 2) as string[];
        doc.text(textLines[0], PDF_MARGIN, ruleY - 4 - (notes.length - 1 - idx) * 4.2);
      });
    }
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(PDF_MARGIN, ruleY, pw - PDF_MARGIN, ruleY);
    doc.setFont("SplineSans", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("SolarSizer Pro", PDF_MARGIN, ph - 9.6);
    doc.text(`Page ${i} of ${total}`, pw - PDF_MARGIN, ph - 9.6, { align: "right" });
  }
  doc.save(fileName);
}

export const PDF_COLORS = { INK, TEXT, MUTED, ON_DARK, ON_DARK_MUTED, SURFACE_2, LINE, CONTROL, ACCENT, ACTION };
