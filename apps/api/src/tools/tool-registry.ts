/**
 * Holds every tool definition and converts them to the Anthropic wire format.
 * Pure: no database, no side effects, so it is trivially unit-testable.
 */
import { Injectable } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ToolDefinition } from './tool.types';

@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) throw new Error(`Tool already registered: ${tool.name}`);
    this.tools.set(tool.name, tool);
  }

  registerAll(tools: ToolDefinition[]): void {
    for (const t of tools) this.register(t);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    // Deterministic order matters for prompt caching: a shuffled tool list
    // changes the request prefix and busts the cache.
    return [...this.tools.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Anthropic tool definitions. `strict: true` makes the API guarantee the
   * input validates against the schema, which is why every schema here uses
   * `additionalProperties: false` (zod-to-json-schema emits it for objects).
   */
  toAnthropicTools(): Anthropic.Beta.BetaToolUnion[] {
    return this.list().map((t) => ({
      name: t.name,
      description: t.description + (t.kind === 'write' ? ' This action requires human approval; it will be queued, not executed immediately.' : ''),
      // Cast: zodToJsonSchema's generic blows up TS inference on ZodTypeAny.
      input_schema: (zodToJsonSchema as (s: unknown, o?: object) => unknown)(t.inputSchema, { $refStrategy: 'none' }) as Anthropic.Beta.BetaTool.InputSchema,
    }));
  }
}
