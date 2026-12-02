import { chunkPages, normalize } from './chunker';

describe('chunkPages', () => {
  it('keeps a short page as a single chunk with page number', () => {
    const chunks = chunkPages(['Hello world.', 'Second page.']);
    expect(chunks).toEqual([
      { page: 1, ordinal: 0, text: 'Hello world.' },
      { page: 2, ordinal: 1, text: 'Second page.' },
    ]);
  });

  it('skips empty pages and normalises whitespace', () => {
    const chunks = chunkPages(['   ', 'A  line\r\n\r\n\r\n\r\nB   line  ']);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toBe('A line\n\nB line');
  });

  it('splits long text into chunks no bigger than maxChars with overlap', () => {
    const para = 'Sentence number one is here. '.repeat(20).trim(); // ~580 chars
    const page = [para, para, para].join('\n\n'); // ~1750 chars
    const chunks = chunkPages([page], { maxChars: 700, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(700);
    // Overlap: chunk 2 begins with the last `overlapChars` of chunk 1.
    expect(chunks[1].text.startsWith(chunks[0].text.slice(-100).trimStart())).toBe(true);
    // Ordinals are global and increasing.
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
  });

  it('hard-splits a single oversized sentence', () => {
    const chunks = chunkPages(['x'.repeat(2000)], { maxChars: 500, overlapChars: 50 });
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(500);
  });
});

describe('normalize', () => {
  it('collapses runs of spaces and 3+ newlines', () => {
    expect(normalize('a \t b\n\n\n\nc')).toBe('a b\n\nc');
  });

  it('strips NUL and control characters that Postgres rejects', () => {
    expect(normalize('Wa\u0000ter he\u0001ater\u0000 $2,450\u007F')).toBe('Water heater $2,450');
    expect(chunkPages(['\u0000\u0000'])).toEqual([]);
  });
});
