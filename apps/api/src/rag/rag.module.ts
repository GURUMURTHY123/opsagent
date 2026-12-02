import { Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { EmbedWorker } from './embed.worker';
import { EMBEDDING_PROVIDER } from './embeddings/embedding.provider';
import { HashEmbeddingProvider } from './embeddings/hash-embedding.provider';
import { VoyageEmbeddingProvider } from './embeddings/voyage-embedding.provider';
import { RagSearchService } from './rag-search.service';

@Module({
  controllers: [DocumentsController],
  providers: [
    {
      // Pick the embedder once at boot based on config.
      provide: EMBEDDING_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.voyageApiKey ? new VoyageEmbeddingProvider(config.voyageApiKey) : new HashEmbeddingProvider(),
    },
    DocumentsService,
    RagSearchService,
    EmbedWorker,
  ],
  exports: [RagSearchService, EMBEDDING_PROVIDER],
})
export class RagModule {}
