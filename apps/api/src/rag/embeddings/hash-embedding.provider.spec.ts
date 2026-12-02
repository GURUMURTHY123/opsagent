import { EMBEDDING_DIM, toVectorLiteral } from './embedding.provider';
import { HashEmbeddingProvider, fnv1a, tokenize } from './hash-embedding.provider';

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

describe('HashEmbeddingProvider', () => {
  const p = new HashEmbeddingProvider();

  it('returns unit vectors of the configured dimension', async () => {
    const [v] = await p.embed(['Water heater replacement pricing'], 'document');
    expect(v).toHaveLength(EMBEDDING_DIM);
    expect(dot(v, v)).toBeCloseTo(1, 5);
  });

  it('is deterministic', () => {
    expect(p.embedOne('same text')).toEqual(p.embedOne('same text'));
  });

  it('ranks a related text above an unrelated one', async () => {
    const [q, related, unrelated] = await p.embed(
      ['how much is a water heater replacement', 'Water heater replacement: $2,450 including haul-away.', 'Employee vacation policy and holiday calendar.'],
      'document',
    );
    expect(dot(q, related)).toBeGreaterThan(dot(q, unrelated));
  });

  it('tokenize lowercases, strips punctuation and stopwords', () => {
    expect(tokenize('The Water-Heater, is $2,450!')).toEqual(['water-heater', '$2', '450']);
  });

  it('fnv1a is stable', () => {
    expect(fnv1a('abc')).toBe(fnv1a('abc'));
    expect(fnv1a('abc')).not.toBe(fnv1a('abd'));
  });

  it('toVectorLiteral formats a pgvector literal', () => {
    expect(toVectorLiteral([0.5, 1, NaN])).toBe('[0.5000000,1.0000000,0]');
  });
});
