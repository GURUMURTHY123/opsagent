/** REST surface for the approval queue (used by the chat UI's approval cards). */
import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { PendingActionStatus } from '@prisma/client';
import { ApprovalsService } from './approvals.service';

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  list(@Query('status') status?: PendingActionStatus) {
    return this.approvals.list(status || undefined);
  }

  @Post(':id/approve')
  approve(@Param('id') id: string) {
    return this.approvals.approve(id);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string) {
    return this.approvals.reject(id);
  }
}
