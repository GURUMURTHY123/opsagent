/**
 * Demo data so the agent has something to talk about. Idempotent: wipes and
 * recreates the business tables (not conversations or documents).
 * Run: npm run db:seed
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const day = (offset: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d;
};

async function main() {
  await prisma.invoice.deleteMany();
  await prisma.job.deleteMany();
  await prisma.customer.deleteMany();

  const [ava, ben, carla, dmitri, elena] = await Promise.all([
    prisma.customer.create({ data: { name: 'Ava Thompson', email: 'ava@example.com', phone: '+1-415-555-0101', address: '12 Pine St, Oakland, CA' } }),
    prisma.customer.create({ data: { name: 'Ben Okafor', email: 'ben.okafor@example.com', phone: '+1-415-555-0102', address: '88 Harbor Way, Alameda, CA' } }),
    prisma.customer.create({ data: { name: 'Carla Mendes', email: 'carla@mendesbakery.com', phone: '+1-510-555-0103', address: '401 Grand Ave, Oakland, CA' } }),
    prisma.customer.create({ data: { name: 'Dmitri Volkov', email: 'dvolkov@example.com', phone: '+1-510-555-0104', address: '7 Lakeshore Dr, Oakland, CA' } }),
    prisma.customer.create({ data: { name: 'Elena Rossi', email: 'elena.rossi@example.com', phone: '+1-925-555-0105', address: '230 Vista Ct, Walnut Creek, CA' } }),
  ]);

  const jobs = await Promise.all([
    prisma.job.create({ data: { customerId: ava.id, title: 'Water heater replacement', description: '50-gal gas unit, garage', status: 'DONE', scheduledFor: day(-12), technician: 'Marco' } }),
    prisma.job.create({ data: { customerId: ben.id, title: 'Kitchen faucet leak', status: 'DONE', scheduledFor: day(-6), technician: 'Priya' } }),
    prisma.job.create({ data: { customerId: carla.id, title: 'Commercial grease trap service', description: 'Quarterly maintenance', status: 'IN_PROGRESS', scheduledFor: day(0, 8), technician: 'Marco' } }),
    prisma.job.create({ data: { customerId: dmitri.id, title: 'Panel upgrade to 200A', description: 'Permit pulled', status: 'SCHEDULED', scheduledFor: day(2, 10), technician: 'Sam' } }),
    prisma.job.create({ data: { customerId: elena.id, title: 'AC not cooling', status: 'SCHEDULED', scheduledFor: day(1, 13), technician: 'Priya' } }),
    prisma.job.create({ data: { customerId: ava.id, title: 'Annual furnace tune-up', status: 'SCHEDULED', scheduledFor: day(9, 9) } }),
    prisma.job.create({ data: { customerId: ben.id, title: 'Sewer line camera inspection', status: 'CANCELLED', scheduledFor: day(-3) } }),
  ]);

  await Promise.all([
    prisma.invoice.create({ data: { jobId: jobs[0].id, customerId: ava.id, amountCents: 245000, status: 'PAID', dueDate: day(-2) } }),
    prisma.invoice.create({ data: { jobId: jobs[1].id, customerId: ben.id, amountCents: 18500, status: 'SENT', dueDate: day(-1) } }), // overdue
    prisma.invoice.create({ data: { jobId: jobs[2].id, customerId: carla.id, amountCents: 62000, status: 'DRAFT', dueDate: day(14) } }),
    prisma.invoice.create({ data: { customerId: dmitri.id, amountCents: 150000, status: 'SENT', dueDate: day(-9) } }), // overdue deposit
  ]);

  console.log(`seeded ${5} customers, ${jobs.length} jobs, 4 invoices`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
