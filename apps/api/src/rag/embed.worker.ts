/**
 * BullMQ worker: turns an uploaded PDF into embedded chunks.
 *
 *   read file -> pdf-parse per page -> chunkPages -> embed in batches
 *   -> INSERT DocumentChunk rows (raw SQL for the vector column) -> READY
 *
 * Runs inside the API process for simplicity. In production you would run it
 * as a separate process (same code, different entrypoint) so a burst of
 * uploads cannot starve HTTP requests.
 */
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Job, Worker } from 'bullmq';
import { promises as fs } from 'fs';
import IORedis from 'ioredis';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { PrismaService } from '../prisma/prisma.service';
import { chunkPages } from './chunker';
import { EMBED_QUEUE, EmbedJobData } from './documents.service';
import { EMBEDDING_PROVIDER, EmbeddingProvider, toVectorLiteral } from './embeddings/embedding.provider';
import { extractPdfPages } from './pdf-text';

@Injectable()
export class EmbedWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmbedWorker.name);
  private worker?: Worker<EmbedJobData>;
  private connection?: IORedis;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_WORKER === '1') return;
    this.connection = new IORedis(this.config.redisUrl, { maxRetriesPerRequest: null });
    this.worker = new Worker<EmbedJobData>(EMBED_QUEUE, (job) => this.process(job), {
      connection: this.connection,
      concurrency: 2,
    });
    this.worker.on('failed', (job, err) => this.logger.error(`job ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`));
  }

  /** Exposed for tests; the Worker just delegates here. */
  async process(job: Job<EmbedJobData>): Promise<void> {
    const { documentId } = job.data;
    const doc = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!doc) return; // deleted before we got to it

    await this.prisma.document.update({ where: { id: documentId }, data: { status: 'PROCESSING', error: null } });
    try {
      const buffer = await fs.readFile(doc.path);
      const pages = await extractPdfPages(buffer);
      const chunks = chunkPages(pages);
      if (chunks.length === 0) throw new Error('No extractable text (scanned PDF?)');

      // Replace any partial chunks from a previous failed attempt.
      await this.prisma.documentChunk.deleteMany({ where: { documentId } });

      for (let i = 0; i < chunks.length; i += 64) {
        const batch = chunks.slice(i, i + 64);
        const vectors = await this.embedder.embed(batch.map((c) => c.text), 'document');
        // One multi-row INSERT per batch. Prisma.join builds "($1,$2,..),($..)".
        const values = batch.map((c, j) =>
          Prisma.sql`(${cuid()}, ${documentId}, ${c.page}, ${c.ordinal}, ${c.text}, ${toVectorLiteral(vectors[j])}::vector)`,
        );
        await this.prisma.$executeRaw(Prisma.sql`
          INSERT INTO "DocumentChunk" ("id", "documentId", "page", "ordinal", "text", "embedding")
          VALUES ${Prisma.join(values)}
        `);
        await job.updateProgress(Math.round(((i + batch.length) / chunks.length) * 100));
      }

      await this.prisma.document.update({ where: { id: documentId }, data: { status: 'READY', pages: pages.length } });
      this.logger.log(`document ${documentId}: ${chunks.length} chunks embedded with ${this.embedder.name}`);
    } catch (err) {
      const message = (err as Error).message;
      // On the last attempt mark FAILED so the UI stops polling; earlier
      // attempts leave it PROCESSING and BullMQ retries.
      const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      if (isLastAttempt) {
        await this.prisma.document.update({ where: { id: documentId }, data: { status: 'FAILED', error: message } });
      }
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    this.connection?.disconnect();
  }
}

/** Small collision-resistant id, same alphabet Prisma's cuid() uses. */
function cuid(): string {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}
