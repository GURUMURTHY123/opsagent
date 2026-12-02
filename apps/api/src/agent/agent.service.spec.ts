/**
 * Tests the agent loop with a scripted fake Anthropic client: no network.
 * Turn script: [assistant calls find_customers] -> [assistant answers].
 */
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { AppConfig } from '../config/app.config';
import type { PrismaService } from '../prisma/prisma.service';
import { ToolRegistry } from '../tools/tool-registry';
import { ToolRunner } from '../tools/tool-runner';
import { defineTool } from '../tools/tool.types';
import type { ApprovalsService } from '../approvals/approvals.service';
import { AgentEvent } from './agent.events';
import { AgentService } from './agent.service';

type ScriptedMessage = Partial<Anthropic.Beta.BetaMessage> & { content: Anthropic.Beta.BetaContentBlock[]; stop_reason: Anthropic.Beta.BetaStopReason };

/** Mimics the SDK's MessageStream: emits text deltas then resolves finalMessage(). */
class FakeStream {
  private handlers: Array<(t: string) => void> = [];
  constructor(private readonly msg: ScriptedMessage) {}
  on(event: 'text', cb: (t: string) => void) {
    if (event === 'text') this.handlers.push(cb);
    return this;
  }
  async finalMessage() {
    for (const b of this.msg.content) if (b.type === 'text') for (const h of this.handlers) h(b.text);
    return this.msg as Anthropic.Beta.BetaMessage;
  }
}

function fakeClient(script: ScriptedMessage[]) {
  const calls: unknown[] = [];
  const client = {
    beta: { messages: { stream: jest.fn((params: { messages: unknown[] }) => { calls.push({ ...params, messages: [...params.messages] }); return new FakeStream(script.shift()!); }) } },
  } as unknown as Anthropic;
  return { client, calls };
}

function fakePrisma() {
  const messages: Array<Record<string, unknown>> = [];
  const convo = { id: 'conv_1', title: 'New conversation' };
  const prisma = {
    message: {
      findMany: jest.fn(async () => messages),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `m_${messages.length + 1}`, createdAt: new Date(), ...data }; messages.push(row); return row; }),
    },
    pendingAction: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id, status: 'PENDING', toolName: 'create_job' })) },
    conversation: {
      findUnique: jest.fn(async () => convo),
      update: jest.fn(async ({ data }: { data: { title: string } }) => { convo.title = data.title; return convo; }),
    },
  } as unknown as PrismaService;
  return { prisma, messages, convo };
}

function setup(script: ScriptedMessage[]) {
  const registry = new ToolRegistry();
  const find = jest.fn(async () => [{ id: 'cus_1', name: 'Ava Thompson' }]);
  registry.register(defineTool({ name: 'find_customers', kind: 'read', description: '', inputSchema: z.object({ query: z.string() }), run: find }));
  registry.register(defineTool({ name: 'create_job', kind: 'write', description: '', inputSchema: z.object({ customerId: z.string(), title: z.string() }), run: async () => ({}) }));
  const approvals = { queue: jest.fn(async () => ({ id: 'pa_9' })) } as unknown as ApprovalsService;
  const runner = new ToolRunner(registry, approvals);
  const { prisma, messages, convo } = fakePrisma();
  const { client, calls } = fakeClient(script);
  const config = { claudeModel: 'claude-opus-5', anthropicApiKey: 'test' } as AppConfig;
  const svc = new AgentService(prisma, registry, runner, config, client);
  const events: AgentEvent[] = [];
  return { svc, events, emit: (e: AgentEvent) => events.push(e), find, messages, convo, calls, approvals };
}

const text = (t: string): Anthropic.Beta.BetaTextBlock => ({ type: 'text', text: t, citations: null });
const toolUse = (id: string, name: string, input: unknown): Anthropic.Beta.BetaToolUseBlock => ({ type: 'tool_use', id, name, input, caller: { type: 'direct' } } as Anthropic.Beta.BetaToolUseBlock);

describe('AgentService.runTurn', () => {
  it('streams text, runs a tool, loops, and persists one assistant row', async () => {
    const { svc, events, emit, find, messages, convo, calls } = setup([
      { content: [toolUse('tu_1', 'find_customers', { query: 'ava' })], stop_reason: 'tool_use' },
      { content: [text('Ava Thompson is customer cus_1.')], stop_reason: 'end_turn' },
    ]);

    await svc.runTurn('conv_1', 'who is ava?', emit);

    expect(find).toHaveBeenCalledWith({ query: 'ava' }, { conversationId: 'conv_1', caller: 'agent' });
    expect(events.map((e) => e.type)).toEqual(['message_start', 'tool_call', 'tool_result', 'text_delta', 'done']);
    expect(events.at(-1)).toEqual({ type: 'done', data: { assistantMessageId: 'm_2', stopReason: 'end_turn' } });

    // Second API call carried assistant tool_use + user tool_result.
    const second = calls[1] as { messages: Anthropic.Beta.BetaMessageParam[] };
    expect(second.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const toolResult = (second.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
    expect(toolResult).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' });
    expect(JSON.parse(toolResult.content as string)).toEqual([{ id: 'cus_1', name: 'Ava Thompson' }]);

    // Persistence: user row + ONE assistant row whose content replays the whole turn.
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: 'assistant', text: 'Ava Thompson is customer cus_1.' });
    expect((messages[1].content as unknown[]).length).toBe(3); // assistant(tool_use), user(tool_result), assistant(text)
    expect((messages[1].toolTrace as unknown[])).toHaveLength(1);
    expect(convo.title).toBe('who is ava?');
  });

  it('emits approval_required for write tools and never executes them', async () => {
    const { svc, events, emit, approvals } = setup([
      { content: [toolUse('tu_2', 'create_job', { customerId: 'cus_1', title: 'Fix sink' })], stop_reason: 'tool_use' },
      { content: [text('Queued for approval.')], stop_reason: 'end_turn' },
    ]);
    await svc.runTurn('conv_1', 'book a job', emit);
    expect(approvals.queue).toHaveBeenCalled();
    const approval = events.find((e) => e.type === 'approval_required');
    expect(approval?.data).toMatchObject({ id: 'pa_9' });
  });

  it('stops safely when a tool call is truncated by max_tokens', async () => {
    const { svc, events, emit, find } = setup([
      { content: [toolUse('tu_3', 'find_customers', { query: 'a' })], stop_reason: 'max_tokens' },
    ]);
    await svc.runTurn('conv_1', 'hi', emit);
    expect(find).not.toHaveBeenCalled();
    expect(events.map((e) => e.type)).toEqual(['message_start', 'error', 'done']);
  });

  it('surfaces refusals with the explanation', async () => {
    const { svc, events, emit } = setup([
      { content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'other', explanation: 'nope' } as unknown as Anthropic.Beta.BetaRefusalStopDetails },
    ]);
    await svc.runTurn('conv_1', 'hi', emit);
    expect(events[1]).toEqual({ type: 'error', data: { message: 'The model declined this request: nope' } });
  });

  it('feeds validation errors back to the model as is_error tool results', async () => {
    const { svc, emit, calls } = setup([
      { content: [toolUse('tu_4', 'find_customers', { wrong: 1 })], stop_reason: 'tool_use' },
      { content: [text('Let me retry.')], stop_reason: 'end_turn' },
    ]);
    await svc.runTurn('conv_1', 'hi', emit);
    const second = calls[1] as { messages: Anthropic.Beta.BetaMessageParam[] };
    const tr = (second.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
    expect(tr.is_error).toBe(true);
    expect(tr.content).toMatch(/Invalid input for find_customers/);
  });
});
