/**
 * Embedding abstraction. Claude has no embeddings endpoint, so we plug in a
 * provider. Two implementations:
 *   - VoyageEmbeddingProvider: real semantic embeddings (Anthropic recommends Voyage).
 *   - HashEmbeddingProvider:   deterministic, offline, NOT semantic. Lets the
 *                              whole pipeline (upload -> chunk -> embed -> search)
 *                              run in dev and tests without any API key.
 * Both return unit-normalised 1024-dim vectors so cosine distance works.
 */
export const EMBEDDING_DIM = 1024;

export interface EmbeddingProvider {
  readonly name: 'voyage' | 'hash';
  /** Embed a batch of texts. Order of output matches input. */
  embed(texts: string[], purpose: 'document' | 'query'): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');

export function normalizeVector(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

/** pgvector literal: '[0.1,0.2,...]' */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(7) : '0')).join(',')}]`;
}
