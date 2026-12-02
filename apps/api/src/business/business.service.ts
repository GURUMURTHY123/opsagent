/**
 * Plain data-access for the business domain (customers, jobs, invoices).
 * Both the tools and the REST dashboard endpoints call this, so the agent and
 * the UI always see identical numbers.
 */
import { Injectable } from '@nestjs/common';
import { InvoiceStatus, JobStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BusinessService {
  constructor(private readonly prisma: PrismaService) {}

  findCustomers(query: string, limit = 10) {
    const q = query.trim();
    return this.prisma.customer.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q } },
            ],
          }
        : undefined,
      orderBy: { name: 'asc' },
      take: limit,
    });
  }

  listCustomers() {
    return this.prisma.customer.findMany({ orderBy: { name: 'asc' }, take: 200 });
  }

  listJobs(filter: { status?: JobStatus; customerId?: string; from?: Date; to?: Date; limit?: number }) {
    const where: Prisma.JobWhereInput = {};
    if (filter.status) where.status = filter.status;
    if (filter.customerId) where.customerId = filter.customerId;
    if (filter.from || filter.to) where.scheduledFor = { gte: filter.from, lte: filter.to };
    return this.prisma.job.findMany({
      where,
      include: { customer: { select: { id: true, name: true } } },
      orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'desc' }],
      take: filter.limit ?? 50,
    });
  }

  getJob(id: string) {
    return this.prisma.job.findUnique({
      where: { id },
      include: { customer: true, invoices: true },
    });
  }

  listInvoices(filter: { status?: InvoiceStatus; overdueOnly?: boolean; limit?: number }) {
    const where: Prisma.InvoiceWhereInput = {};
    if (filter.status) where.status = filter.status;
    if (filter.overdueOnly) {
      where.status = { in: ['SENT', 'DRAFT'] };
      where.dueDate = { lt: new Date() };
    }
    return this.prisma.invoice.findMany({
      where,
      include: { customer: { select: { id: true, name: true } }, job: { select: { id: true, title: true } } },
      orderBy: { dueDate: 'asc' },
      take: filter.limit ?? 50,
    });
  }

  async summary() {
    const [customers, jobsByStatus, invoicesByStatus, overdue, outstanding, paid] = await Promise.all([
      this.prisma.customer.count(),
      this.prisma.job.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.invoice.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.invoice.count({ where: { status: { in: ['SENT', 'DRAFT'] }, dueDate: { lt: new Date() } } }),
      this.prisma.invoice.aggregate({ _sum: { amountCents: true }, where: { status: { in: ['SENT', 'DRAFT'] } } }),
      this.prisma.invoice.aggregate({ _sum: { amountCents: true }, where: { status: 'PAID' } }),
    ]);
    const jc = (s: JobStatus) => jobsByStatus.find((r) => r.status === s)?._count._all ?? 0;
    const ic = (s: InvoiceStatus) => invoicesByStatus.find((r) => r.status === s)?._count._all ?? 0;
    return {
      customers,
      jobs: {
        total: jobsByStatus.reduce((n, r) => n + r._count._all, 0),
        scheduled: jc('SCHEDULED'),
        inProgress: jc('IN_PROGRESS'),
        done: jc('DONE'),
        cancelled: jc('CANCELLED'),
      },
      invoices: {
        total: invoicesByStatus.reduce((n, r) => n + r._count._all, 0),
        draft: ic('DRAFT'),
        sent: ic('SENT'),
        paid: ic('PAID'),
        overdue,
        outstandingCents: outstanding._sum.amountCents ?? 0,
        paidCents: paid._sum.amountCents ?? 0,
      },
    };
  }

  // ----- writes (only reached through an approved PendingAction) -----

  async createJob(input: { customerId: string; title: string; description?: string; scheduledFor?: Date; technician?: string }) {
    const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new Error(`Customer ${input.customerId} not found`);
    return this.prisma.job.create({ data: { ...input, status: 'SCHEDULED' } });
  }

  async draftInvoice(input: { jobId: string; amountCents: number; dueDate?: Date }) {
    // One transaction: read the job, then create the invoice bound to its customer.
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.job.findUnique({ where: { id: input.jobId } });
      if (!job) throw new Error(`Job ${input.jobId} not found`);
      return tx.invoice.create({
        data: { jobId: job.id, customerId: job.customerId, amountCents: input.amountCents, dueDate: input.dueDate, status: 'DRAFT' },
      });
    });
  }
}
