/**
 * Extract text page-by-page from a PDF buffer using pdf-parse (pdf.js under
 * the hood). pdf-parse concatenates pages by default; the `pagerender` hook
 * lets us keep page boundaries, which we need for "[title p.3]" citations.
 *
 * Spacing is decided by geometry, not by item boundaries: some PDFs emit one
 * text item per word, others one per LETTER. Joining items with spaces turns
 * the latter into "d i x". Instead we look at the horizontal gap between the
 * previous item's right edge and the next item's left edge and only insert a
 * space when the gap is wide enough to be a word break.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse: (buf: Buffer, opts?: Record<string, unknown>) => Promise<{ numpages: number; text: string }> = require('pdf-parse');

interface TextItem {
  str: string;
  transform: number[]; // [scaleX, skewY, skewX, scaleY, x, y]
  width: number;
  height?: number;
  hasEOL?: boolean;
}

export function itemsToText(items: TextItem[]): string {
  let text = '';
  let lastX: number | undefined;
  let lastRight: number | undefined;
  let lastY: number | undefined;

  for (const item of items) {
    if (!item.str) continue;
    const x = item.transform[4];
    const y = item.transform[5];
    const fontSize = item.height || Math.abs(item.transform[3]) || 10;

    if (lastY !== undefined && Math.abs(y - lastY) > fontSize * 0.5) {
      text += '\n'; // new line on the page
    } else if (lastRight !== undefined && lastX !== undefined) {
      const gap = x - lastRight;
      // A word break is roughly a quarter of the font size; letters inside a
      // word sit within a tiny fraction of it. Anything clearly positive and
      // wider than that fraction is a space.
      if (gap > fontSize * 0.12 && !text.endsWith(' ') && !item.str.startsWith(' ')) text += ' ';
    }

    text += item.str;
    if (item.hasEOL) text += '\n';
    lastX = x;
    lastRight = x + (item.width || 0);
    lastY = y;
  }
  return text;
}

export async function extractPdfPages(buffer: Buffer): Promise<string[]> {
  const pages: string[] = [];
  await pdfParse(buffer, {
    pagerender: async (pageData: { getTextContent: () => Promise<{ items: TextItem[] }> }) => {
      const content = await pageData.getTextContent();
      const text = itemsToText(content.items);
      pages.push(text);
      return text;
    },
  });
  return pages;
}
