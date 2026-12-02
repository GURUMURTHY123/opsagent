/**
 * Voyage AI embeddings (https://docs.voyageai.com). voyage-3-lite returns
 * 512-dim by default; we request output_dimension 1024 via voyage-3-large
 * compatible models... to keep the schema simple we use `voyage-3.5-lite`
 * with `output_dimension: 1024` (supported dims: 256/512/1024/2048).
 * Batches of up to 128 texts per request, retried once on 429/5xx.
 */
import { EmbeddingProvider, EMBEDDING_DIM, normalizeVector } from './embedding.provider';

export class VoyageEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'voyage' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model = 'voyage-3.5-lite',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async embed(texts: string[], purpose: 'document' | 'query'): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 128) {
      out.push(...(await this.embedBatch(texts.slice(i, i + 128), purpose)));
    }
    return out;
  }

  private async embedBatch(input: string[], purpose: 'document' | 'query', attempt = 0): Promise<number[][]> {
    const res = await this.fetchImpl('https://api.voyageai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ input, model: this.model, input_type: purpose, output_dimension: EMBEDDING_DIM }),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 1) {
      await new Promise((r) => setTimeout(r, 1500));
      return this.embedBatch(input, purpose, attempt + 1);
    }
    if (!res.ok) throw new Error(`Voyage embeddings failed: ${res.status} ${await res.text()}`);
    const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
    return json.data.sort((a, b) => a.index - b.index).map((d) => normalizeVector(d.embedding));
  }
}
