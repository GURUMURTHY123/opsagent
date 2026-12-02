/**
 * Wires concrete tool definitions into the registry at boot. Adding a tool =
 * write a defineTool() and list it here; both the agent and MCP pick it up.
 */
import { Module, OnModuleInit } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { BusinessModule } from '../business/business.module';
import { BusinessService } from '../business/business.service';
import { RagModule } from '../rag/rag.module';
import { RagSearchService } from '../rag/rag-search.service';
import { businessTools } from './definitions/business.tools';
import { searchDocsTool } from './definitions/search-docs.tool';
import { ToolRegistry } from './tool-registry';
import { ToolRunner } from './tool-runner';

@Module({
  imports: [ApprovalsModule, BusinessModule, RagModule],
  providers: [ToolRunner],
  exports: [ToolRunner, ApprovalsModule],
})
export class ToolsModule implements OnModuleInit {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly business: BusinessService,
    private readonly search: RagSearchService,
  ) {}

  onModuleInit(): void {
    if (this.registry.list().length > 0) return; // hot-reload safety
    this.registry.registerAll([...businessTools(this.business), searchDocsTool(this.search)]);
  }
}
