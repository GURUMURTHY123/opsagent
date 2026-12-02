/** Read-only REST endpoints that power the dashboard page. */
import { Controller, Get, Query } from '@nestjs/common';
import { InvoiceStatus, JobStatus } from '@prisma/client';
import { BusinessService } from './business.service';

@Controller('business')
export class BusinessController {
  constructor(private readonly business: BusinessService) {}

  @Get('summary')
  summary() {
    return this.business.summary();
  }

  @Get('jobs')
  jobs(@Query('status') status?: JobStatus) {
    return this.business.listJobs({ status: status || undefined });
  }

  @Get('customers')
  customers() {
    return this.business.listCustomers();
  }

  @Get('invoices')
  invoices(@Query('status') status?: InvoiceStatus) {
    return this.business.listInvoices({ status: status || undefined });
  }
}
