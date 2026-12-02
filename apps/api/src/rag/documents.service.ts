/**
 * Document lifecycle: upload -> PENDING -> (worker) PROCESSING -> READY | FAILED.
 * Upload only stores the file and enqueues a job; heavy work (PDF parsing,
 * embedding API calls) happens in the BullMQ worker so the HTTP request
 * returns immediately.
 */
import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { Document } from '@prisma/client';
import { Queue } from 'bullmq';
import { promises as fs } from 'fs';
import IORedis from 'ioredis';
import * as path from 'path';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { PrismaService } from '../prisma/prisma.service';

export const EMBED_QUEUE = 'embed-document';
export interface EmbedJobData {
  documentId: string;
}

@Injectable()
export class DocumentsService implements OnModuleDestroy {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly queue: Queue<EmbedJobData>;
  private readonly connection: IORedis;

  constructor(private readonly prisma: PrismaService, @Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
    this.queue = new Queue<EmbedJobData>(EMBED_QUEUE, {
      connection: this.connection,
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 100, removeOnFail: 100 },
    });
  }

  async list() {
    const docs = await this.prisma.document.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { chunks: true } } },
    });
    return docs.map(({ _count, path: _p, ...d }) => ({ ...d, chunkCount: _count.chunks }));
  }

  async upload(file: { originalname: string; buffer: Buffer; mimetype: string }, title?: string): Promise<Document> {
    if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
      throw new Error('Only PDF files are supported');
    }
    await fs.mkdir(this.config.uploadDir, { recursive: true });
    const safeName = `${Date.now()}-${file.originalname.replace(/[^\w.-]+/g, '_')}`;
    const filePath = path.join(this.config.uploadDir, safeName);
    await fs.writeFile(filePath, file.buffer);

    const doc = await this.prisma.document.create({
      data: { title: title?.trim() || file.originalname.replace(/\.pdf$/i, ''), filename: file.originalname, path: filePath },
    });
    // jobId = documentId makes the enqueue idempotent (re-uploads of the same
    // row cannot create duplicate embedding jobs).
    await this.queue.add('embed', { documentId: doc.id }, { jobId: doc.id });
    this.logger.log(`queued embedding for document ${doc.id} (${doc.title})`);
    return doc;
  }

  async remove(id: string): Promise<void> {
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException(`Document ${id} not found`);
    await this.prisma.document.delete({ where: { id } }); // chunks cascade
    await fs.rm(doc.path, { force: true });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    this.connection.disconnect();
  }
}
