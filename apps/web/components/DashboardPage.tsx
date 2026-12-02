// Dashboard page: summary cards from GET /business/summary and three compact
// tables (jobs, invoices, customers) from the /business list endpoints. All
// four requests run in parallel on mount. Amounts arrive as cents and are
// shown as USD.
"use client";

import { useEffect, useState } from "react";
import { Briefcase, Receipt, Users, Wallet } from "lucide-react";
import {
  business,
  errorMessage,
  formatDate,
  formatUSD,
  type BusinessSummary,
  type Customer,
  type Invoice,
  type Job,
} from "@/lib/api";
import { Alert, Badge, Card, Spinner } from "@/components/ui";

interface Data {
  summary: BusinessSummary;
  jobs: Job[];
  invoices: Invoice[];
  customers: Customer[];
}

export function DashboardPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [summary, jobs, invoices, customers] = await Promise.all([
          business.summary(),
          business.jobs(),
          business.invoices(),
          business.customers(),
        ]);
        setData({ summary, jobs, invoices, customers });
      } catch (e) {
        setError(`Could not load dashboard: ${errorMessage(e)}`);
      }
    })();
  }, []);

  if (error) {
    return (
      <div className="p-6">
        <Alert>{error}</Alert>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted">
        <Spinner />
      </div>
    );
  }

  const { summary: s, jobs, invoices, customers } = data;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted">Read-only view of the same data the assistant's tools query.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Users} label="Customers" value={String(s.customers)} />
        <StatCard
          icon={Briefcase}
          label="Jobs"
          value={String(s.jobs.total)}
          sub={`${s.jobs.scheduled} scheduled · ${s.jobs.inProgress} in progress · ${s.jobs.done} done`}
        />
        <StatCard
          icon={Receipt}
          label="Invoices"
          value={String(s.invoices.total)}
          sub={`${s.invoices.draft} draft · ${s.invoices.sent} sent · ${s.invoices.paid} paid · ${s.invoices.overdue} overdue`}
        />
        <StatCard
          icon={Wallet}
          label="Outstanding"
          value={formatUSD(s.invoices.outstandingCents)}
          sub={`${formatUSD(s.invoices.paidCents)} collected`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Jobs" count={jobs.length}>
          <Table
            head={["Title", "Customer", "Status", "Scheduled", "Technician"]}
            rows={jobs.slice(0, 10).map((j) => [
              j.title,
              j.customer?.name ?? "—",
              <Badge key="s" status={j.status} />,
              formatDate(j.scheduledFor),
              j.technician ?? "—",
            ])}
          />
        </Section>

        <Section title="Invoices" count={invoices.length}>
          <Table
            head={["Job", "Customer", "Amount", "Status", "Due"]}
            rows={invoices.slice(0, 10).map((inv) => [
              inv.job?.title ?? "—",
              inv.customer?.name ?? "—",
              <span key="a" className="tabular-nums">{formatUSD(inv.amountCents)}</span>,
              <Badge key="s" status={inv.status} />,
              formatDate(inv.dueDate),
            ])}
          />
        </Section>

        <Section title="Customers" count={customers.length} className="lg:col-span-2">
          <Table
            head={["Name", "Email", "Phone", "Address"]}
            rows={customers.slice(0, 10).map((c) => [
              c.name,
              c.email ?? "—",
              c.phone ?? "—",
              c.address ?? "—",
            ])}
          />
        </Section>
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted">
        <Icon size={14} /> {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </Card>
  );
}

function Section({
  title,
  count,
  className = "",
  children,
}: {
  title: string;
  count: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-xs text-muted">{count > 10 ? `showing 10 of ${count}` : `${count} total`}</span>
      </div>
      {children}
    </Card>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-4 py-6 text-center text-muted">
                Nothing here yet.
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((cell, j) => (
                <td key={j} className="px-4 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
