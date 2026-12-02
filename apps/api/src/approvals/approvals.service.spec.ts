import { ConflictException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service';
import { ToolRegistry } from '../tools/tool-registry';
import { defineTool } from '../tools/tool.types';
import { ApprovalsService } from './approvals.service';

/** Minimal in-memory stand-in for prisma.pendingAction. */
function fakePrisma() {
  const rows = new Map<string, Record<string, unknown>>();
  let n = 0;
  const pendingAction = {
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `pa_${++n}`, status: 'PENDING', result: null, error: null, decidedAt: null, createdAt: new Date(), ...data };
      rows.set(row.id, row);
      return row;
    }),
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = { ...rows.get(where.id)!, ...data };
      rows.set(where.id, row);
      return row;
    }),
    findMany: jest.fn(async () => [...rows.values()]),
  };
  return { prisma: { pendingAction } as unknown as PrismaService, rows };
}

function setup(runImpl: (i: { name: string }) => Promise<unknown> = async (i) => ({ id: 'job_1', ...i })) {
  const registry = new ToolRegistry();
  const run = jest.fn(runImpl);
  registry.register(defineTool({ name: 'create_thing', kind: 'write', description: '', inputSchema: z.object({ name: z.string().min(2) }), run }));
  const { prisma, rows } = fakePrisma();
  return { svc: new ApprovalsService(prisma, registry), run, rows, prisma };
}

describe('ApprovalsService', () => {
  it('queue() stores a PENDING row', async () => {
    const { svc } = setup();
    const a = await svc.queue('create_thing', { name: 'widget' }, 'conv_1');
    expect(a).toMatchObject({ status: 'PENDING', toolName: 'create_thing', conversationId: 'conv_1' });
  });

  it('approve() runs the tool with caller=approval and marks EXECUTED', async () => {
    const { svc, run } = setup();
    const a = await svc.queue('create_thing', { name: 'widget' }, 'conv_1');
    const done = await svc.approve(a.id);
    expect(run).toHaveBeenCalledWith({ name: 'widget' }, { caller: 'approval', conversationId: 'conv_1' });
    expect(done.status).toBe('EXECUTED');
    expect(done.result).toEqual({ id: 'job_1', name: 'widget' });
  });

  it('approve() marks FAILED when the tool throws', async () => {
    const { svc } = setup(async () => { throw new Error('db down'); });
    const a = await svc.queue('create_thing', { name: 'widget' });
    const done = await svc.approve(a.id);
    expect(done.status).toBe('FAILED');
    expect(done.error).toBe('db down');
  });

  it('approve() re-validates stored input against the current schema', async () => {
    const { svc, run } = setup();
    const a = await svc.queue('create_thing', { name: 'x' }); // too short for schema
    const done = await svc.approve(a.id);
    expect(done.status).toBe('FAILED');
    expect(done.error).toMatch(/no longer valid/);
    expect(run).not.toHaveBeenCalled();
  });

  it('reject() marks REJECTED and a second decision conflicts', async () => {
    const { svc } = setup();
    const a = await svc.queue('create_thing', { name: 'widget' });
    expect((await svc.reject(a.id)).status).toBe('REJECTED');
    await expect(svc.approve(a.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('unknown ids 404', async () => {
    const { svc } = setup();
    await expect(svc.approve('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
