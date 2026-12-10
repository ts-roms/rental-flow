import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 56;
const BODY_SIZE = 10.5;
const HEADING_SIZE = 13;
const LINE_GAP = 1.45;

/** Characters the standard PDF fonts can draw. Anything else becomes "?". */
const TYPOGRAPHIC: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '…': '...',
  ' ': ' ',
  '₱': 'PHP ',
};

export function printable(text: string): string {
  let out = '';
  for (const char of text) {
    const replaced = TYPOGRAPHIC[char];
    if (replaced !== undefined) out += replaced;
    else if (char === '\n' || char === '\t') out += char === '\t' ? '  ' : char;
    else {
      const code = char.codePointAt(0) ?? 0;
      // Printable ASCII and Latin-1 are safe in WinAnsi.
      out += (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff) ? char : '?';
    }
  }
  return out;
}

/** Breaks one paragraph into lines that fit `width`. Very long words are split. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (candidate: string) => font.widthOfTextAtSize(candidate, size) <= width;
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (!fits(word)) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(word.slice(0, cut))) cut -= 1;
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export interface ContractPdfInput {
  title: string;
  businessName: string;
  /** The agreement text. Lines starting with "# " are headings. */
  text: string;
  footer: string;
}

/** Lays the agreement out as an A4 PDF with page numbers. */
export async function buildContractPdf(input: ContractPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(printable(input.title));
  pdf.setAuthor(printable(input.businessName));
  pdf.setCreator('RentFlow');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = A4.width - MARGIN * 2;
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage([A4.width, A4.height]);
    pages.push(page);
    y = A4.height - MARGIN;
  };
  const draw = (line: string, font: PDFFont, size: number) => {
    const step = size * LINE_GAP;
    if (y - step < MARGIN + 24) newPage();
    y -= step;
    page.drawText(line, { x: MARGIN, y, size, font, color: rgb(0.1, 0.1, 0.12) });
  };

  newPage();
  draw(printable(input.businessName), bold, 16);
  y -= 6;

  for (const raw of printable(input.text).split('\n')) {
    const line = raw.trimEnd();
    if (line.trim() === '') {
      y -= BODY_SIZE * 0.7;
      continue;
    }
    if (line.startsWith('# ')) {
      y -= 6;
      for (const part of wrap(line.slice(2), bold, HEADING_SIZE, width))
        draw(part, bold, HEADING_SIZE);
      y -= 2;
      continue;
    }
    for (const part of wrap(line, regular, BODY_SIZE, width)) draw(part, regular, BODY_SIZE);
  }

  const footer = printable(input.footer);
  pages.forEach((each, index) => {
    const label = `${footer}   Page ${index + 1} of ${pages.length}`;
    each.drawText(label, {
      x: MARGIN,
      y: MARGIN - 20,
      size: 8,
      font: regular,
      color: rgb(0.4, 0.4, 0.45),
    });
  });
  return pdf.save();
}
