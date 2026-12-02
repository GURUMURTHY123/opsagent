/**
 * One PrismaClient for the whole app, connected on module init and
 * disconnected on shutdown. Every service that needs the database injects
 * this instead of creating its own client (connection pools are expensive).
 *
 * The connection string comes from AppConfig (which has a localhost default),
 * so the app does not depend on Prisma finding a DATABASE_URL env var itself.
 */
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../config/app.config';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ datasourceUrl: config.databaseUrl });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
