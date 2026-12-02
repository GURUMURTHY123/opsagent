/**
 * Executes a tool call coming from the agent loop or the MCP server.
 *
 * 1. Look the tool up.
 * 2. Validate the raw input with Zod (never trust model output blindly).
 * 3. Read tools run immediately. Write tools are queued for approval and the
 *    caller gets a "queued" outcome to relay back to the model / user.
 */
import { Injectable, Logger } from '@nestjs/common';
import { ApprovalsService } from '../approvals/approvals.service';
import { ToolRegistry } from './tool-registry';
import type { ToolContext, ToolOutcome } from './tool.types';

@Injectable()
export class ToolRunner {
  private readonly logger = new Logger(ToolRunner.name);

  constructor(private readonly registry: ToolRegistry, private readonly approvals: ApprovalsService) {}

  async invoke(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
    const tool = this.registry.get(name);
    if (!tool) return { ok: false, error: `Unknown tool: ${name}` };

    const parsed = tool.inputSchema.safeParse(rawInput);
    if (!parsed.success) {
      // Tell the model precisely what was wrong so it can self-correct.
      return { ok: false, error: `Invalid input for ${name}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` };
    }

    if (tool.kind === 'write') {
      const summary = tool.summarize ? tool.summarize(parsed.data) : `${name} ${JSON.stringify(parsed.data)}`;
      const action = await this.approvals.queue(name, parsed.data, ctx.conversationId);
      return {
        ok: true,
        queued: true,
        pendingActionId: action.id,
        summary,
        output: { status: 'queued_for_approval', pendingActionId: action.id, summary },
      };
    }

    try {
      const output = await tool.run(parsed.data, ctx);
      return { ok: true, output };
    } catch (err) {
      this.logger.warn(`tool ${name} failed: ${(err as Error).message}`);
      return { ok: false, error: `${name} failed: ${(err as Error).message}` };
    }
  }
}
