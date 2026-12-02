/** Liveness endpoint; also tells you which embedder and model are active. */
import { Controller, Get, Inject } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { EMBEDDING_PROVIDER, EmbeddingProvider } from '../rag/embeddings/embedding.provider';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider,
  ) {}

  @Get()
  health() {
    return { ok: true, model: this.config.claudeModel, embeddings: this.embedder.name, anthropicKeyConfigured: Boolean(this.config.anthropicApiKey) };
  }
}
