/**
 * Root module. Read this top-down to see the whole app:
 *   Prisma (db) -> Business (domain) -> Rag (documents) -> Approvals -> Tools
 *   -> Chat (agent + SSE) and Mcp (external agents) -> Health.
 */
import { Global, Module } from '@nestjs/common';
import { ApprovalsModule } from './approvals/approvals.module';
import { BusinessModule } from './business/business.module';
import { ChatModule } from './chat/chat.module';
import { APP_CONFIG, loadConfig } from './config/app.config';
import { HealthController } from './health/health.controller';
import { McpModule } from './mcp/mcp.module';
import { PrismaModule } from './prisma/prisma.module';
import { RagModule } from './rag/rag.module';
import { ToolsModule } from './tools/tools.module';

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}

@Module({
  imports: [ConfigModule, PrismaModule, BusinessModule, RagModule, ApprovalsModule, ToolsModule, ChatModule, McpModule],
  controllers: [HealthController],
})
export class AppModule {}
