import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { printable, wrap } from '../../rentals/domain/contract-pdf.js';

export interface ReceiptPdfInput {
  number: string;
  business: { name: string; legalName: string; address: string; taxRegistrationNo: string };
  issuedAt: string;
  receivedAt: string;
  customer: string;
  bookingReference: string;
  method: string;
  reference: string;
  currency: string;
  lines: { label: string; amount: string }[];
  total: string;
  receivedBy: string;
}

export const RECEIPT_NOTICE =
  'This acknowledges a payment received. It is not an official receipt or invoice registered with the Bureau of Internal Revenue.';

/** A one-page A5 acknowledgment of a payment. */
export async function buildReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(printable(`Acknowledgment receipt ${input.number}`));
  pdf.setAuthor(printable(input.business.name));
  pdf.setCreator('RentFlow');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([419.53, 595.28]);
  const margin = 36;
  const width = page.getWidth() - margin * 2;
  const grey = rgb(0.4, 0.4, 0.4);
  let y = page.getHeight() - margin;

  const line = (text: string, size = 9.5, font = regular, color = rgb(0, 0, 0)) => {
    for (const part of wrap(printable(text), font, size, width)) {
      y -= size * 1.45;
      page.drawText(part, { x: margin, y, size, font, color });
    }
  };
  const pair = (label: string, value: string, font = regular) => {
    y -= 9.5 * 1.6;
    page.drawText(printable(label), { x: margin, y, size: 9.5, font, color: grey });
    const fitted = wrap(printable(value), font, 9.5, width * 0.62)[0] ?? '';
    page.drawText(fitted, {
      x: margin + width - font.widthOfTextAtSize(fitted, 9.5),
      y,
      size: 9.5,
      font,
    });
  };
  const rule = () => {
    y -= 8;
    page.drawLine({
      start: { x: margin, y },
      end: { x: margin + width, y },
      thickness: 0.5,
      color: rgb(0.8, 0.8, 0.8),
    });
  };

  line(input.business.name, 14, bold);
  if (input.business.legalName && input.business.legalName !== input.business.name) {
    line(input.business.legalName, 9, regular, grey);
  }
  if (input.business.address) line(input.business.address, 9, regular, grey);
  if (input.business.taxRegistrationNo) {
    line(`TIN ${input.business.taxRegistrationNo}`, 9, regular, grey);
  }
  y -= 10;
  line('Acknowledgment receipt', 12, bold);
  pair('Number', input.number, bold);
  pair('Issued', input.issuedAt);
  rule();
  pair('Received from', input.customer);
  pair('Booking', input.bookingReference);
  pair('Received on', input.receivedAt);
  pair('Method', input.method);
  if (input.reference) pair('Reference', input.reference);
  rule();
  for (const each of input.lines) pair(each.label, `${input.currency} ${each.amount}`);
  rule();
  pair('Total received', `${input.currency} ${input.total}`, bold);
  if (input.receivedBy) pair('Received by', input.receivedBy);
  y -= 18;
  line(RECEIPT_NOTICE, 8, regular, grey);
  return pdf.save();
}
