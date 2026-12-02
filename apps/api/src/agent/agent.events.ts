/**
 * Events the agent loop emits while a turn runs. The chat controller writes
 * them to the SSE stream; the MCP server and tests can also consume them.
 * Keeping this a plain discriminated union means the agent knows nothing
 * about HTTP.
 */
import type { PendingAction } from '@prisma/client';

export type AgentEvent =
  | { type: 'message_start'; data: { conversationId: string; userMessageId: string } }
  | { type: 'text_delta'; data: { text: string } }
  | { type: 'tool_call'; data: { id: string; name: string; input: unknown } }
  | { type: 'tool_result'; data: { id: string; name: string; output: unknown; isError: boolean } }
  | { type: 'approval_required'; data: PendingAction }
  | { type: 'error'; data: { message: string } }
  | { type: 'done'; data: { assistantMessageId: string | null; stopReason: string } };

export type EmitFn = (event: AgentEvent) => void;

/** UI-friendly record of one tool call, stored on the assistant Message row. */
export interface ToolTraceEntry {
  name: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  pendingActionId?: string;
}
