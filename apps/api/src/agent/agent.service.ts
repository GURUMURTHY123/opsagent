/**
 * The agent loop. One call to runTurn() = one user message answered.
 *
 *   history + user msg ──▶ Claude (streaming) ──▶ text deltas to the UI
 *                              │
 *                              ├─ stop_reason end_turn  → persist, done
 *                              ├─ stop_reason tool_use  → run tools, append
 *                              │     assistant + tool_result blocks, loop again
 *                              ├─ pause_turn            → append, loop again
 *                              └─ refusal / max_tokens  → stop safely
 *
 * The loop is written by hand (not the SDK tool runner) so every step is
 * visible: this file is the one to read to understand "how tool calling works".
 */
import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { PrismaService } from '../prisma/prisma.service';
import { ToolRegistry } from '../tools/tool-registry';
import { ToolRunner } from '../tools/tool-runner';
import { AgentEvent, EmitFn, ToolTraceEntry } from './agent.events';
import { SYSTEM_PROMPT } from './system-prompt';

type Msg = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlock;

const MAX_ITERATIONS = 12;
/** DI token for overriding the Anthropic client (tests / e2e with a stub). */
export const ANTHROPIC_CLIENT = Symbol('ANTHROPIC_CLIENT');

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private readonly client: Anthropic;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ToolRegistry,
    private readonly tools: ToolRunner,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    /** Optional override for tests: a fake client that yields scripted streams. */
    @Optional() @Inject(ANTHROPIC_CLIENT) client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic({ apiKey: config.anthropicApiKey });
  }

  async runTurn(conversationId: string, userText: string, emit: EmitFn, signal?: AbortSignal): Promise<void> {
    // 1. Load prior turns and append the new user message (persisted first so
    //    a crash mid-turn never loses what the user typed).
    const history = await this.loadHistory(conversationId);
    const userMsg = await this.prisma.message.create({
      data: { conversationId, role: 'user', text: userText, content: [{ role: 'user', content: userText }] as unknown as Prisma.InputJsonValue },
    });
    emit({ type: 'message_start', data: { conversationId, userMessageId: userMsg.id } });

    const messages: Msg[] = [...history, { role: 'user', content: userText }];
    const turnMessages: Msg[] = []; // everything the assistant side produced this turn
    const trace: ToolTraceEntry[] = [];
    let finalText = '';
    let stopReason = 'end_turn';

    try {
      for (let i = 0; i < MAX_ITERATIONS; i++) {
        const stream = this.client.beta.messages.stream(
          {
            model: this.config.claudeModel,
            max_tokens: 16000,
            system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
            tools: this.registry.toAnthropicTools(),
            messages,
            // Claude 4.6+ models use adaptive thinking. Haiku 4.5 still needs
            // the older fixed budget, so we branch on the model name.
            thinking: /haiku/i.test(this.config.claudeModel)
              ? { type: 'enabled', budget_tokens: 2048 }
              : { type: 'adaptive' },
            // Server-side refusal fallback: if the primary model declines for a
            // safety category, Anthropic re-runs on a fallback model in the
            // same request. Harmless for this domain; remove if undesired.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          },
          { signal },
        );
        stream.on('text', (delta) => emit({ type: 'text_delta', data: { text: delta } }));
        const message = await stream.finalMessage();
        stopReason = message.stop_reason ?? 'end_turn';

        const text = message.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
        if (text) finalText = finalText ? `${finalText}\n${text}` : text;

        if (stopReason === 'refusal') {
          const why = message.stop_details?.type === 'refusal' ? message.stop_details.explanation : undefined;
          emit({ type: 'error', data: { message: `The model declined this request${why ? `: ${why}` : '.'}` } });
          break;
        }
        if (stopReason === 'pause_turn') {
          push(messages, turnMessages, { role: 'assistant', content: message.content });
          continue;
        }

        const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
        if (stopReason === 'max_tokens' && toolUses.length > 0) {
          // A tool input cut off by max_tokens can still parse as valid JSON;
          // never execute it.
          emit({ type: 'error', data: { message: 'Response was cut off before a tool call completed. Please try again.' } });
          break;
        }
        if (toolUses.length === 0) {
          // Final answer: keep it in the replayable history and stop.
          push(messages, turnMessages, { role: 'assistant', content: message.content });
          break;
        }

        push(messages, turnMessages, { role: 'assistant', content: message.content });

        // 2. Execute every tool call in this turn concurrently and return ALL
        //    results in ONE user message (splitting them teaches the model to
        //    stop making parallel calls).
        const results = await Promise.all(toolUses.map((tu) => this.execute(tu, conversationId, emit, trace)));
        push(messages, turnMessages, { role: 'user', content: results });
      }
    } catch (err) {
      stopReason = 'error';
      this.logger.error(`turn failed for ${conversationId}: ${(err as Error).message}`);
      emit({ type: 'error', data: { message: describeError(err) } });
    }

    // 3. Persist the assistant side of the turn as ONE row (text + trace for
    //    the UI, full API messages for faithful replay).
    let assistantMessageId: string | null = null;
    if (turnMessages.length > 0 || finalText) {
      // If the last thing we sent was tool results with no assistant reply
      // (error mid-loop), drop the dangling tool_result so history stays valid.
      const replay = turnMessages[turnMessages.length - 1]?.role === 'user' ? turnMessages.slice(0, -1) : turnMessages;
      if (finalText && replay[replay.length - 1]?.role !== 'assistant') replay.push({ role: 'assistant', content: finalText });
      const row = await this.prisma.message.create({
        data: {
          conversationId,
          role: 'assistant',
          text: finalText,
          content: replay as unknown as Prisma.InputJsonValue,
          toolTrace: trace as unknown as Prisma.InputJsonValue,
        },
      });
      assistantMessageId = row.id;
      await this.maybeTitle(conversationId, userText);
    }
    emit({ type: 'done', data: { assistantMessageId, stopReason } });
  }

  private async execute(
    tu: Anthropic.Beta.BetaToolUseBlock,
    conversationId: string,
    emit: EmitFn,
    trace: ToolTraceEntry[],
  ): Promise<Anthropic.Beta.BetaToolResultBlockParam> {
    emit({ type: 'tool_call', data: { id: tu.id, name: tu.name, input: tu.input } });
    const outcome = await this.tools.invoke(tu.name, tu.input, { conversationId, caller: 'agent' });

    const entry: ToolTraceEntry = { name: tu.name, input: tu.input, output: outcome.ok ? outcome.output : outcome.error, isError: !outcome.ok };
    if (outcome.ok && 'queued' in outcome) {
      entry.pendingActionId = outcome.pendingActionId;
      const action = await this.prisma.pendingAction.findUnique({ where: { id: outcome.pendingActionId } });
      if (action) emit({ type: 'approval_required', data: action });
    }
    trace.push(entry);
    emit({ type: 'tool_result', data: { id: tu.id, name: tu.name, output: entry.output, isError: entry.isError } });

    return {
      type: 'tool_result',
      tool_use_id: tu.id,
      content: JSON.stringify(entry.output ?? null),
      ...(entry.isError ? { is_error: true } : {}),
    };
  }

  /** Flatten stored rows back into the exact API message sequence. */
  private async loadHistory(conversationId: string): Promise<Msg[]> {
    const rows = await this.prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' } });
    return rows.flatMap((r) => r.content as unknown as Msg[]);
  }

  private async maybeTitle(conversationId: string, userText: string): Promise<void> {
    const convo = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (convo && convo.title === 'New conversation') {
      const title = userText.trim().replace(/\s+/g, ' ').slice(0, 60);
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { title } });
    }
  }
}

function push(all: Msg[], turn: Msg[], m: Msg): void {
  all.push(m);
  turn.push(m);
}

/** Most-specific-first error mapping using the SDK's typed errors. */
export function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Anthropic API key is missing or invalid (set ANTHROPIC_API_KEY).';
  // Thrown by the SDK before any request when no credentials can be resolved.
  if (/resolve authentication method/i.test((err as Error)?.message ?? '')) {
    return 'No Anthropic credentials configured. Set ANTHROPIC_API_KEY in .env and restart the API.';
  }
  if (err instanceof Anthropic.RateLimitError) return 'Rate limited by the Anthropic API. Try again in a moment.';
  if (err instanceof Anthropic.BadRequestError) return `Bad request to the model API: ${err.message}`;
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach the Anthropic API.';
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  return (err as Error)?.message ?? 'Unknown error';
}

export type { AgentEvent, Block };
