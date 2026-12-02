/**
 * Tools over the business data. Read tools run immediately; the two write
 * tools at the bottom are gated behind approval by ToolRunner.
 *
 * Tool descriptions are written FOR THE MODEL: say when to use the tool, what
 * the arguments mean, and what comes back. Good descriptions reduce wrong calls.
 */
import { z } from 'zod';
import { BusinessService } from '../../business/business.service';
import { defineTool, ToolDefinition } from '../tool.types';

const isoDate = z.string().datetime({ offset: true }).describe('ISO-8601 timestamp, e.g. 2026-10-02T09:00:00Z');

export function businessTools(business: BusinessService): ToolDefinition[] {
  return [
    defineTool({
      name: 'find_customers',
      kind: 'read',
      description: 'Search customers by partial name, email or phone. Use this first to resolve a customer name to an id before listing their jobs or creating work for them.',
      inputSchema: z.object({
        query: z.string().min(1).describe('Partial name, email or phone number'),
        limit: z.number().int().min(1).max(25).optional(),
      }),
      run: ({ query, limit }) => business.findCustomers(query, limit),
    }),

    defineTool({
      name: 'list_jobs',
      kind: 'read',
      description: 'List jobs, optionally filtered by status, customer and scheduled date range. Returns up to 50 jobs with customer names.',
      inputSchema: z.object({
        status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'DONE', 'CANCELLED']).optional(),
        customerId: z.string().optional(),
        from: isoDate.optional(),
        to: isoDate.optional(),
      }),
      run: ({ status, customerId, from, to }) =>
        business.listJobs({ status, customerId, from: from ? new Date(from) : undefined, to: to ? new Date(to) : undefined }),
    }),

    defineTool({
      name: 'get_job',
      kind: 'read',
      description: 'Get one job by id, including its customer and invoices.',
      inputSchema: z.object({ id: z.string().min(1) }),
      run: async ({ id }) => (await business.getJob(id)) ?? { error: `Job ${id} not found` },
    }),

    defineTool({
      name: 'list_invoices',
      kind: 'read',
      description: 'List invoices. Use overdueOnly=true for unpaid invoices past their due date. Amounts are in cents.',
      inputSchema: z.object({
        status: z.enum(['DRAFT', 'SENT', 'PAID']).optional(),
        overdueOnly: z.boolean().optional(),
      }),
      run: ({ status, overdueOnly }) => business.listInvoices({ status, overdueOnly }),
    }),

    defineTool({
      name: 'business_summary',
      kind: 'read',
      description: 'Counts of customers, jobs by status and invoices by status, plus outstanding and paid totals in cents. Use for "how are we doing" style questions.',
      inputSchema: z.object({}),
      run: () => business.summary(),
    }),

    // ---------------- write tools (approval required) ----------------

    defineTool({
      name: 'create_job',
      kind: 'write',
      description: 'Create a new scheduled job for a customer. Resolve the customerId with find_customers first. The job is queued for human approval and is NOT created until approved; tell the user it is awaiting approval.',
      inputSchema: z.object({
        customerId: z.string().min(1),
        title: z.string().min(3).max(120),
        description: z.string().max(2000).optional(),
        scheduledFor: isoDate.optional(),
        technician: z.string().max(80).optional(),
      }),
      summarize: (i) => `Create job "${i.title}" for customer ${i.customerId}${i.scheduledFor ? ` on ${i.scheduledFor}` : ''}`,
      run: (i) =>
        business.createJob({ ...i, scheduledFor: i.scheduledFor ? new Date(i.scheduledFor) : undefined }),
    }),

    defineTool({
      name: 'draft_invoice',
      kind: 'write',
      description: 'Draft an invoice for an existing job. amountCents is an integer number of cents (e.g. $250.00 -> 25000). Queued for human approval; not created until approved.',
      inputSchema: z.object({
        jobId: z.string().min(1),
        amountCents: z.number().int().positive(),
        dueDate: isoDate.optional(),
      }),
      summarize: (i) => `Draft invoice of $${(i.amountCents / 100).toFixed(2)} for job ${i.jobId}`,
      run: (i) => business.draftInvoice({ ...i, dueDate: i.dueDate ? new Date(i.dueDate) : undefined }),
    }),
  ];
}
