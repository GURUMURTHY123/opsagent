/**
 * Vector similarity search over DocumentChunk.embedding using pgvector.
 * `<=>` is cosine distance (0 = identical, 2 = opposite); score = 1 - distance.
 * Prisma cannot type the vector column, so this is raw SQL with a parameter.
 */
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EMBEDDING_PROVIDER, EmbeddingProvider, toVectorLiteral } from './embeddings/embedding.provider';

export interface SearchHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  page: number;
  text: string;
  score: number;
}

@Injectable()
export class RagSearchService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider,
  ) {}

  async search(query: string, k = 5): Promise<SearchHit[]> {
    const [qv] = await this.embedder.embed([query], 'query');
    return this.searchByVector(qv, k);
  }

  async searchByVector(vector: number[], k: number): Promise<SearchHit[]> {
    const literal = toVectorLiteral(vector);
    const rows = await this.prisma.$queryRaw<Array<SearchHit & { score: number }>>(Prisma.sql`
      SELECT c."id"        AS "chunkId",
             c."documentId",
             d."title"     AS "documentTitle",
             c."page",
             c."text",
             1 - (c."embedding" <=> ${literal}::vector) AS "score"
      FROM "DocumentChunk" c
      JOIN "Document" d ON d."id" = c."documentId"
      WHERE c."embedding" IS NOT NULL AND d."status" = 'READY'
      ORDER BY c."embedding" <=> ${literal}::vector
      LIMIT ${k}
    `);
    return rows.map((r) => ({ ...r, score: Number(r.score) }));
  }
}
