/**
 * Human-in-the-loop gate for write tools.
 *
 * State machine:  PENDING --approve--> APPROVED --run ok--> EXECUTED
 *                    |                    \--run fails--> FAILED
 *                    \--reject---> REJECTED
 *
 * `queue()` is called by ToolRunner instead of running a write tool.
 * `approve()` re-validates the stored input against the tool's Zod schema and
 * runs the tool's real side effect. Re-validation matters: schemas can change
 * between queueing and approval.
 */
import { Injectable, Logger, NotFoundException, ConflictException } from '@nestjs/common';
import { PendingAction, PendingActionStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ToolRegistry } from '../tools/tool-registry';

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(private readonly prisma: PrismaService, private readonly registry: ToolRegistry) {}

  async queue(toolName: string, input: unknown, conversationId?: string): Promise<PendingAction> {
    return this.prisma.pendingAction.create({
      data: { toolName, input: input as Prisma.InputJsonValue, conversationId },
    });
  }

  list(status?: PendingActionStatus): Promise<PendingAction[]> {
    return this.prisma.pendingAction.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async approve(id: string): Promise<PendingAction> {
    const action = await this.getPending(id);
    const tool = this.registry.get(action.toolName);
    if (!tool) return this.fail(id, `Tool no longer exists: ${action.toolName}`);

    const parsed = tool.inputSchema.safeParse(action.input);
    if (!parsed.success) return this.fail(id, `Stored input no longer valid: ${parsed.error.message}`);

    await this.prisma.pendingAction.update({ where: { id }, data: { status: 'APPROVED', decidedAt: new Date() } });
    try {
      const result = await tool.run(parsed.data, { caller: 'approval', conversationId: action.conversationId ?? undefined });
      return this.prisma.pendingAction.update({
        where: { id },
        data: { status: 'EXECUTED', result: (result ?? null) as Prisma.InputJsonValue },
      });
    } catch (err) {
      this.logger.error(`approved action ${id} (${action.toolName}) failed: ${(err as Error).message}`);
      return this.fail(id, (err as Error).message);
    }
  }

  async reject(id: string): Promise<PendingAction> {
    await this.getPending(id);
    return this.prisma.pendingAction.update({ where: { id }, data: { status: 'REJECTED', decidedAt: new Date() } });
  }

  private async getPending(id: string): Promise<PendingAction> {
    const action = await this.prisma.pendingAction.findUnique({ where: { id } });
    if (!action) throw new NotFoundException(`Pending action ${id} not found`);
    if (action.status !== 'PENDING') throw new ConflictException(`Action ${id} is already ${action.status}`);
    return action;
  }

  private fail(id: string, error: string): Promise<PendingAction> {
    return this.prisma.pendingAction.update({ where: { id }, data: { status: 'FAILED', error, decidedAt: new Date() } });
  }
}
