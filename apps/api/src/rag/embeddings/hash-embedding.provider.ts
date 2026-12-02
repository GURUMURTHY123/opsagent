/**
 * Offline embedding: hashed bag-of-words with bigrams ("feature hashing").
 * Each token is hashed to a bucket in [0, 1024); the vector counts tokens per
 * bucket, then is L2-normalised. Identical text -> identical vector, and texts
 * that share words land close together. It is a stand-in, not a semantic model.
 */
import { EmbeddingProvider, EMBEDDING_DIM, normalizeVector } from './embedding.provider';

export class HashEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'hash' as const;

  async embed(texts: string[], _purpose?: "document" | "query"): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  embedOne(text: string): number[] {
    const vec = new Array<number>(EMBEDDING_DIM).fill(0);
    const tokens = tokenize(text);
    for (let i = 0; i < tokens.length; i++) {
      vec[fnv1a(tokens[i]) % EMBEDDING_DIM] += 1;
      if (i + 1 < tokens.length) vec[fnv1a(tokens[i] + ' ' + tokens[i + 1]) % EMBEDDING_DIM] += 0.5;
    }
    return normalizeVector(vec);
  }
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%.\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/** 32-bit FNV-1a hash: fast, deterministic, good enough for bucketing. */
export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const STOPWORDS = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has', 'you', 'your', 'our', 'not', 'but', 'all', 'any', 'can', 'will', 'into', 'than', 'then', 'them', 'they', 'its', 'per', 'is', 'in', 'of', 'to', 'on', 'at', 'by', 'or', 'an', 'as', 'be', 'it', 'if', 'do']);
