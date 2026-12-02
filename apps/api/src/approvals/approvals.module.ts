import { Module } from '@nestjs/common';
import { ToolRegistry } from '../tools/tool-registry';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';

/**
 * ApprovalsService needs the registry to re-run approved tools, and
 * ToolRunner (in ToolsModule) needs ApprovalsService to queue writes.
 * To avoid a module cycle, the registry itself is provided here and
 * re-exported; ToolsModule imports this module.
 */
@Module({
  controllers: [ApprovalsController],
  providers: [ToolRegistry, ApprovalsService],
  exports: [ToolRegistry, ApprovalsService],
})
export class ApprovalsModule {}
