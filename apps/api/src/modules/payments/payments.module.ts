import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { FinanceReportsService } from './application/finance-reports.service.js';
import { IdempotencyService } from './application/idempotency.service.js';
import { LedgerService } from './application/ledger.service.js';
import { PaymentWebhooksService } from './application/payment-webhooks.service.js';
import { PaymentsService } from './application/payments.service.js';
import {
  BookingFinanceController,
  FinanceController,
  PaymentWebhooksController,
  PaymentsController,
  RefundsController,
} from './http/payments.controller.js';
import { PaymentProviders } from './providers/payment-providers.js';

@Module({
  imports: [DocumentsModule],
  controllers: [
    PaymentsController,
    RefundsController,
    BookingFinanceController,
    FinanceController,
    PaymentWebhooksController,
  ],
  providers: [
    PaymentsService,
    LedgerService,
    IdempotencyService,
    FinanceReportsService,
    PaymentWebhooksService,
    PaymentProviders,
  ],
  exports: [PaymentsService, PaymentProviders, FinanceReportsService],
})
export class PaymentsModule {}
