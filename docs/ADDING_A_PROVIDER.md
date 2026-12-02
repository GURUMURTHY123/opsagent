# Adding another AI provider (OpenAI, Gemini, local models)

Today `apps/api/src/agent/agent.service.ts` talks to Claude directly through the Anthropic SDK. This guide shows how to put a small **provider interface** in front of the model so the same agent loop can run on Claude, OpenAI, or anything else. Tools, approvals, documents and the UI do not change.

The code below is complete enough to copy into the project. The Claude implementation is a direct refactor of what already runs. The OpenAI implementation follows the public Chat Completions API and is marked where you should double-check against the current OpenAI docs before relying on it (it is not exercised by the test suite).

---

## 1. The idea in one picture

```
AgentService (loop, approvals, persistence, SSE events)
      │  uses only these neutral types
      ▼
LlmProvider interface  ──▶  ClaudeProvider   (Anthropic SDK)
                        ──▶  OpenAiProvider   (openai SDK)
                        ──▶  ...any other
```

The loop needs exactly three things from a model:

1. Send: system prompt + conversation history + tool definitions.
2. Receive, streamed: text pieces as they arrive.
3. Receive, at the end: the final text, the list of tool calls (name, id, arguments), and why it stopped (`end_turn`, `tool_use`, `max_tokens`, `refusal`).

Everything else (how Anthropic or OpenAI shape their JSON) stays inside the provider.

---

## 2. Neutral types — `apps/api/src/agent/llm/llm.types.ts`

```ts
/**
 * Provider-neutral message and result shapes. The agent loop speaks only
 * these. Each provider converts to/from its own wire format.
 */
export type LlmRole = 'user' | 'assistant' | 'tool';

/** One tool call the model asked for. `id` is echoed back with the result. */
export interface LlmToolCall {
  id: string;
  name: string;
  input: unknown; // already JSON-parsed
}

/** One result we send back for a tool call. */
export interface LlmToolResult {
  toolCallId: string;
  content: string;   // JSON string
  isError?: boolean;
}

/** Neutral conversation entry. Stored in Message.content so history is provider-independent. */
export type LlmMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: LlmToolCall[] }
  | { role: 'tool'; results: LlmToolResult[] };

/** A tool as the model sees it. JSON Schema is the common denominator. */
export interface LlmToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema object
}

export type LlmStopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface LlmTurnResult {
  text: string;
  toolCalls: LlmToolCall[];
  stopReason: LlmStopReason;
  /** Human-readable reason when stopReason === 'refusal' (optional). */
  refusalExplanation?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools: LlmToolSpec[];
  maxTokens: number;
  signal?: AbortSignal;
  /** Called for every streamed text fragment. */
  onText: (delta: string) => void;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** Run one model turn (one request), streaming text, returning the parsed result. */
  complete(req: LlmRequest): Promise<LlmTurnResult>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
```

---

## 3. Claude implementation — `apps/api/src/agent/llm/claude.provider.ts`

This is the existing behaviour moved behind the interface: streaming, adaptive thinking, prompt caching on the system prompt, server-side refusal fallbacks, and the neutral-to-Anthropic message mapping.

```ts
import Anthropic from '@anthropic-ai/sdk';
import type { LlmMessage, LlmProvider, LlmRequest, LlmStopReason, LlmTurnResult } from './llm.types';

export class ClaudeProvider implements LlmProvider {
  readonly name = 'anthropic';

  constructor(readonly model: string, private readonly client = new Anthropic()) {}

  async complete(req: LlmRequest): Promise<LlmTurnResult> {
    const stream = this.client.beta.messages.stream(
      {
        model: this.model,
        max_tokens: req.maxTokens,
        system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
        tools: req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
        })),
        messages: toAnthropicMessages(req.messages),
        thinking: /haiku/i.test(this.model) ? { type: 'enabled', budget_tokens: 2048 } : { type: 'adaptive' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal: req.signal },
    );
    stream.on('text', req.onText);
    const msg = await stream.finalMessage();

    const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
    const toolCalls = msg.content
      .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, input: b.input }));

    return {
      text,
      toolCalls,
      stopReason: mapStop(msg.stop_reason),
      refusalExplanation: msg.stop_details?.type === 'refusal' ? msg.stop_details.explanation ?? undefined : undefined,
      usage: { inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens },
    };
  }
}

function mapStop(s: Anthropic.Beta.BetaStopReason | null): LlmStopReason {
  switch (s) {
    case 'end_turn': case 'stop_sequence': return 'end_turn';
    case 'tool_use': return 'tool_use';
    case 'max_tokens': return 'max_tokens';
    case 'refusal': return 'refusal';
    default: return 'other';
  }
}

/** Neutral history -> Anthropic messages. Tool results become a `user` message of tool_result blocks. */
export function toAnthropicMessages(history: LlmMessage[]): Anthropic.Beta.BetaMessageParam[] {
  return history.map((m): Anthropic.Beta.BetaMessageParam => {
    if (m.role === 'user') return { role: 'user', content: m.text };
    if (m.role === 'assistant') {
      const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
      if (m.text) blocks.push({ type: 'text', text: m.text });
      for (const c of m.toolCalls) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.input as Record<string, unknown> });
      return { role: 'assistant', content: blocks };
    }
    return {
      role: 'user',
      content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.toolCallId, content: r.content, ...(r.isError ? { is_error: true } : {}) })),
    };
  });
}
```

> Note: storing history in the neutral format drops Claude's `thinking` blocks between turns. That is acceptable for this app. If you later want to keep them, store the raw Anthropic content alongside the neutral form and let `ClaudeProvider` prefer it.

---

## 4. OpenAI implementation — `apps/api/src/agent/llm/openai.provider.ts`

Install the SDK: `npm install -w apps/api openai`. Set `OPENAI_API_KEY`.

OpenAI's Chat Completions API expresses the same ideas with different names: `tools[].function`, `tool_calls` on the assistant message, and a `tool` role message per result. When streaming, tool-call arguments arrive as string fragments that must be concatenated per `index` and JSON-parsed at the end.

```ts
// Verified against the OpenAI Node SDK shape as of 2026; re-check field names
// in https://platform.openai.com/docs/api-reference/chat/streaming before use.
import OpenAI from 'openai';
import type { LlmMessage, LlmProvider, LlmRequest, LlmStopReason, LlmTurnResult } from './llm.types';

export class OpenAiProvider implements LlmProvider {
  readonly name = 'openai';

  constructor(readonly model: string, private readonly client = new OpenAI()) {}

  async complete(req: LlmRequest): Promise<LlmTurnResult> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.model,
        max_completion_tokens: req.maxTokens,
        stream: true,
        stream_options: { include_usage: true },
        messages: [{ role: 'system', content: req.system }, ...toOpenAiMessages(req.messages)],
        tools: req.tools.map((t) => ({
          type: 'function' as const,
          function: { name: t.name, description: t.description, parameters: t.inputSchema, strict: false },
        })),
      },
      { signal: req.signal },
    );

    let text = '';
    let finish: string | null = null;
    let usage: LlmTurnResult['usage'];
    // Tool calls stream in pieces keyed by index; accumulate then parse.
    const partial = new Map<number, { id: string; name: string; args: string }>();

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (choice?.delta?.content) {
        text += choice.delta.content;
        req.onText(choice.delta.content);
      }
      for (const tc of choice?.delta?.tool_calls ?? []) {
        const slot = partial.get(tc.index) ?? { id: '', name: '', args: '' };
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.args += tc.function.arguments;
        partial.set(tc.index, slot);
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (chunk.usage) usage = { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
    }

    const toolCalls = [...partial.values()].map((p) => ({
      id: p.id,
      name: p.name,
      input: safeJson(p.args),
    }));

    return { text, toolCalls, stopReason: mapFinish(finish, toolCalls.length > 0), usage };
  }
}

function safeJson(s: string): unknown {
  try { return s ? JSON.parse(s) : {}; } catch { return { __invalid_json: s }; } // ToolRunner's Zod check will reject this
}

function mapFinish(f: string | null, hasTools: boolean): LlmStopReason {
  if (f === 'tool_calls' || (f === 'stop' && hasTools)) return 'tool_use';
  if (f === 'stop') return 'end_turn';
  if (f === 'length') return 'max_tokens';
  if (f === 'content_filter') return 'refusal';
  return 'other';
}

/** Neutral history -> OpenAI messages. Each tool result is its own `tool` message. */
export function toOpenAiMessages(history: LlmMessage[]): OpenAI.Chat.ChatCompletionMessageParam[] {
  const out: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  for (const m of history) {
    if (m.role === 'user') out.push({ role: 'user', content: m.text });
    else if (m.role === 'assistant') {
      out.push({
        role: 'assistant',
        content: m.text || null,
        tool_calls: m.toolCalls.length
          ? m.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.input) } }))
          : undefined,
      });
    } else {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.toolCallId, content: r.content });
    }
  }
  return out;
}
```

Gemini, Mistral, or a local model behind an OpenAI-compatible server (Ollama, vLLM, LM Studio) can reuse `OpenAiProvider` by passing a custom `baseURL`:

```ts
new OpenAiProvider('llama3.1', new OpenAI({ baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' }));
```

---

## 5. Choosing the provider — `apps/api/src/agent/llm/llm.module.ts`

```ts
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { ClaudeProvider } from './claude.provider';
import { LLM_PROVIDER } from './llm.types';
import { OpenAiProvider } from './openai.provider';

@Global()
@Module({
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        switch (config.llmProvider) {          // add `llmProvider: env.LLM_PROVIDER ?? 'anthropic'` to app.config.ts
          case 'openai': return new OpenAiProvider(config.llmModel);
          case 'anthropic':
          default: return new ClaudeProvider(config.llmModel);
        }
      },
    },
  ],
  exports: [LLM_PROVIDER],
})
export class LlmModule {}
```

`.env` then looks like:

```
LLM_PROVIDER=anthropic      # or openai
LLM_MODEL=claude-opus-5     # or gpt-4.1, etc.
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...
```

---

## 6. The agent loop using the interface

Only the middle of `runTurn()` changes. Compare with the current `agent.service.ts`: the SDK call, the content-block filtering, and the stop-reason checks collapse into the provider call.

```ts
// inside AgentService (constructor now injects @Inject(LLM_PROVIDER) private readonly llm: LlmProvider)

const history: LlmMessage[] = await this.loadHistory(conversationId);   // neutral format now
const messages: LlmMessage[] = [...history, { role: 'user', text: userText }];
const turnMessages: LlmMessage[] = [];

for (let i = 0; i < MAX_ITERATIONS; i++) {
  const result = await this.llm.complete({
    system: SYSTEM_PROMPT,
    messages,
    tools: this.registry.toLlmTools(),          // registry gains this: name/description/JSON schema only
    maxTokens: 16000,
    signal,
    onText: (delta) => emit({ type: 'text_delta', data: { text: delta } }),
  });

  if (result.text) finalText = finalText ? `${finalText}\n${result.text}` : result.text;

  if (result.stopReason === 'refusal') {
    emit({ type: 'error', data: { message: `The model declined this request${result.refusalExplanation ? `: ${result.refusalExplanation}` : '.'}` } });
    break;
  }
  if (result.stopReason === 'max_tokens' && result.toolCalls.length > 0) {
    emit({ type: 'error', data: { message: 'Response was cut off before a tool call completed. Please try again.' } });
    break;
  }

  const assistant: LlmMessage = { role: 'assistant', text: result.text, toolCalls: result.toolCalls };
  push(messages, turnMessages, assistant);
  if (result.toolCalls.length === 0) break;

  const results = await Promise.all(result.toolCalls.map((c) => this.execute(c, conversationId, emit, trace)));
  push(messages, turnMessages, { role: 'tool', results });
}
```

And `execute()` returns an `LlmToolResult` instead of an Anthropic block:

```ts
return { toolCallId: call.id, content: JSON.stringify(entry.output ?? null), isError: entry.isError || undefined };
```

`ToolRegistry.toLlmTools()`:

```ts
toLlmTools(): LlmToolSpec[] {
  return this.list().map((t) => ({
    name: t.name,
    description: t.description + (t.kind === 'write' ? ' This action requires human approval; it will be queued, not executed immediately.' : ''),
    inputSchema: (zodToJsonSchema as (s: unknown, o?: object) => unknown)(t.inputSchema, { $refStrategy: 'none' }) as Record<string, unknown>,
  }));
}
```

---

## 7. Migration checklist

1. Create `agent/llm/` with the four files above; add `LlmModule` to `AppModule`.
2. Change `Message.content` to store `LlmMessage[]` (neutral). Existing rows in the Anthropic format can be dropped in dev (`npm run db:seed` does not touch conversations; delete them from the Conversations table or wipe with `docker compose down -v`).
3. Refactor `AgentService` as in section 6. Update `agent.service.spec.ts`: the fake becomes a fake `LlmProvider` returning scripted `LlmTurnResult`s, which is simpler than the current fake stream.
4. Add a `claude.provider.spec.ts` that checks `toAnthropicMessages()` mapping, and an `openai.provider.spec.ts` for `toOpenAiMessages()` and the streaming accumulator (feed it a scripted async iterator of chunks).
5. Run `npm run typecheck && npm test`.

## 8. Things that differ between providers

| Topic | Anthropic | OpenAI Chat Completions |
|---|---|---|
| Tool definition | `tools[].input_schema` (JSON Schema) | `tools[].function.parameters` (JSON Schema) |
| Model asks for a tool | `tool_use` content block, `stop_reason: "tool_use"` | `tool_calls[]` on the assistant message, `finish_reason: "tool_calls"` |
| Sending results back | one `user` message containing `tool_result` blocks | one `tool` message **per** result |
| Parallel calls | several `tool_use` blocks in one message | several entries in `tool_calls` |
| Streaming tool args | `input_json_delta` events | `delta.tool_calls[i].function.arguments` fragments |
| System prompt | top-level `system` field | first message with `role: "system"` |
| Prompt caching | explicit `cache_control` | automatic prefix caching |
| Reasoning | `thinking` param (adaptive / budget) | `reasoning_effort` on reasoning models |
| Safety stop | `stop_reason: "refusal"` + `stop_details` | `finish_reason: "content_filter"` |

The neutral layer in section 2 hides all of these from the rest of the app.
