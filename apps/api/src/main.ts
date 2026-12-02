/** Process entrypoint: load .env, boot Nest, enable CORS for the web app, listen. */
import 'reflect-metadata';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load the repo-root .env (../../.env from apps/api) and, if present, a local
// apps/api/.env. Real environment variables always win over file values.
for (const file of [path.resolve(__dirname, '../../../.env'), path.resolve(process.cwd(), '.env')]) {
  dotenv.config({ path: file, override: false });
}

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfig } from './config/app.config';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  app.enableCors({ origin: [config.webOrigin, /^http:\/\/localhost:\d+$/], credentials: false });
  app.enableShutdownHooks(); // lets BullMQ + Prisma close cleanly on SIGTERM
  await app.listen(config.port);
  new Logger('bootstrap').log(`OpsAgent API on http://localhost:${config.port} (model=${config.claudeModel}, embeddings=${config.voyageApiKey ? 'voyage' : 'hash'})`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
