/**
 * The one tool definition shape used everywhere. The same object is adapted
 * to an Anthropic `tool` (for the chat agent) and to an MCP tool (for Claude
 * Desktop), so a tool is written exactly once.
 *
 * `kind: 'write'` tools never run directly from the agent loop. They are
 * queued as a PendingAction and only executed after a human approves them.
 */
import { z } from 'zod';

export type ToolKind = 'read' | 'write';

export interface ToolContext {
  /** Conversation the call belongs to, if any (MCP calls have none). */
  conversationId?: string;
  /** Who is calling: 'agent' (chat loop), 'mcp', or 'approval' (re-running an approved write). */
  caller: 'agent' | 'mcp' | 'approval';
}

export interface ToolDefinition<TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  kind: ToolKind;
  inputSchema: TSchema;
  /** For write tools this is the REAL side effect; it only runs after approval. */
  run(input: z.infer<TSchema>, ctx: ToolContext): Promise<unknown>;
  /** Optional one-line human summary shown on the approval card. */
  summarize?(input: z.infer<TSchema>): string;
}

/** Helper that keeps the generic inference tidy at the definition site. */
export function defineTool<TSchema extends z.ZodTypeAny>(def: ToolDefinition<TSchema>): ToolDefinition<TSchema> {
  return def;
}

/** What the agent loop / MCP get back from ToolRunner.invoke(). */
export type ToolOutcome =
  | { ok: true; output: unknown }
  | { ok: false; error: string }
  | { ok: true; queued: true; pendingActionId: string; summary: string; output: unknown };
