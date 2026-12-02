/**
 * Splits page text into overlapping chunks for embedding.
 *
 * Why chunk? Embedding models have input limits and retrieval works best on
 * passages of a few hundred tokens. Why overlap? So a sentence that straddles a
 * boundary is fully present in at least one chunk.
 *
 * Strategy: split on paragraph breaks first, then pack paragraphs into chunks
 * up to `maxChars`, falling back to a hard split for very long paragraphs.
 * Pure function: easy to unit test.
 */
export interface Chunk {
  page: number;
  ordinal: number;
  text: string;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

export function chunkPages(pages: string[], opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? 800;
  const overlap = Math.min(opts.overlapChars ?? 150, Math.floor(maxChars / 2));
  const chunks: Chunk[] = [];
  let ordinal = 0;

  pages.forEach((raw, pageIdx) => {
    const text = normalize(raw);
    if (!text) return;
    for (const piece of splitText(text, maxChars, overlap)) {
      chunks.push({ page: pageIdx + 1, ordinal: ordinal++, text: piece });
    }
  });
  return chunks;
}

/**
 * Collapse whitespace runs but keep paragraph breaks as "\n\n".
 * Also strips NUL and other control characters: PDF extraction sometimes
 * yields 0x00 bytes, and Postgres rejects them in text columns (error 22021).
 */
export function normalize(raw: string): string {
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim();
}

function splitText(text: string, maxChars: number, overlap: number): string[] {
  if (text.length <= maxChars) return [text];

  const paragraphs = text.split(/\n\n+/);
  const out: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim()) out.push(current.trim());
    // Carry the tail of the previous chunk into the next one (overlap).
    current = overlap > 0 && current.length > overlap ? current.slice(-overlap) : '';
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      // Hard-split an oversized paragraph on sentence-ish boundaries.
      for (const sentence of para.split(/(?<=[.!?])\s+/)) {
        if ((current + ' ' + sentence).length > maxChars) flush();
        if (sentence.length > maxChars) {
          for (let i = 0; i < sentence.length; i += maxChars - overlap) {
            out.push(sentence.slice(i, i + maxChars));
          }
          current = '';
        } else {
          current = current ? `${current} ${sentence}` : sentence;
        }
      }
      continue;
    }
    if ((current + '\n\n' + para).length > maxChars) flush();
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current.trim()) out.push(current.trim());
  return out.filter((c) => c.length > 0);
}
