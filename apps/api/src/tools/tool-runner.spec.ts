import { z } from 'zod';
import type { ApprovalsService } from '../approvals/approvals.service';
import { ToolRegistry } from './tool-registry';
import { ToolRunner } from './tool-runner';
import { defineTool } from './tool.types';

function setup() {
  const registry = new ToolRegistry();
  const run = jest.fn(async (i: { q: string }) => ({ echoed: i.q }));
  const writeRun = jest.fn(async () => ({ created: true }));
  registry.registerAll([
    defineTool({ name: 'echo', kind: 'read', description: 'Echo', inputSchema: z.object({ q: z.string().min(1) }), run }),
    defineTool({ name: 'boom', kind: 'read', description: 'Throws', inputSchema: z.object({}), run: async () => { throw new Error('kaboom'); } }),
    defineTool({
      name: 'make_thing', kind: 'write', description: 'Write', inputSchema: z.object({ name: z.string() }),
      summarize: (i) => `Make ${i.name}`, run: writeRun,
    }),
  ]);
  const approvals = { queue: jest.fn(async (toolName: string, input: unknown, conversationId?: string) => ({ id: 'pa_1', toolName, input, conversationId })) } as unknown as ApprovalsService;
  return { registry, runner: new ToolRunner(registry, approvals), run, writeRun, approvals };
}

describe('ToolRegistry', () => {
  it('lists tools in deterministic (alphabetical) order and emits JSON schema', () => {
    const { registry } = setup();
    const tools = registry.toAnthropicTools() as Array<{ name: string; input_schema: { properties?: Record<string, unknown>; additionalProperties?: boolean } }>;
    expect(tools.map((t) => t.name)).toEqual(['boom', 'echo', 'make_thing']);
    expect(tools[1].input_schema.properties).toHaveProperty('q');
    expect(tools[1].input_schema.additionalProperties).toBe(false);
  });

  it('rejects duplicate registration', () => {
    const { registry } = setup();
    expect(() => registry.register(defineTool({ name: 'echo', kind: 'read', description: '', inputSchema: z.object({}), run: async () => null }))).toThrow(/already registered/);
  });
});

describe('ToolRunner.invoke', () => {
  it('runs a read tool with validated input', async () => {
    const { runner, run } = setup();
    const out = await runner.invoke('echo', { q: 'hi' }, { caller: 'agent' });
    expect(out).toEqual({ ok: true, output: { echoed: 'hi' } });
    expect(run).toHaveBeenCalledWith({ q: 'hi' }, { caller: 'agent' });
  });

  it('returns a descriptive error for invalid input instead of running', async () => {
    const { runner, run } = setup();
    const out = await runner.invoke('echo', { q: '' }, { caller: 'agent' });
    expect(out.ok).toBe(false);
    expect((out as { error: string }).error).toMatch(/Invalid input for echo: q:/);
    expect(run).not.toHaveBeenCalled();
  });

  it('reports unknown tools', async () => {
    const { runner } = setup();
    expect(await runner.invoke('nope', {}, { caller: 'mcp' })).toEqual({ ok: false, error: 'Unknown tool: nope' });
  });

  it('turns thrown errors into ok:false so the model can recover', async () => {
    const { runner } = setup();
    expect(await runner.invoke('boom', {}, { caller: 'agent' })).toEqual({ ok: false, error: 'boom failed: kaboom' });
  });

  it('queues write tools for approval instead of running them', async () => {
    const { runner, writeRun, approvals } = setup();
    const out = await runner.invoke('make_thing', { name: 'widget' }, { caller: 'agent', conversationId: 'c1' });
    expect(writeRun).not.toHaveBeenCalled();
    expect(approvals.queue).toHaveBeenCalledWith('make_thing', { name: 'widget' }, 'c1');
    expect(out).toMatchObject({ ok: true, queued: true, pendingActionId: 'pa_1', summary: 'Make widget' });
  });
});
