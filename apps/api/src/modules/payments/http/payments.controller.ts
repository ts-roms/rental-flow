import type { ZodType } from 'zod';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  BookingFinance,
  FinanceSummary,
  PaymentConfig,
  PaymentInfo,
  ReceiptInfo,
  RefundInfo,
  TrialBalance,
} from '@rentflow/types';
import {
  depositDeductSchema,
  financeSummaryQuerySchema,
  idParamSchema,
  ledgerQuerySchema,
  outstandingQuerySchema,
  paymentCreateSchema,
  paymentQuerySchema,
  paymentRejectSchema,
  paymentVerifySchema,
  refundCreateSchema,
  refundQuerySchema,
  type DepositDeductInput,
  type FinanceSummaryQuery,
  type LedgerQuery,
  type OutstandingQuery,
  type PaymentCreateInput,
  type PaymentQuery,
  type PaymentRejectInput,
  type PaymentVerifyInput,
  type RefundCreateInput,
  type RefundQuery,
} from '@rentflow/validation';
import type { Request } from 'express';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  Public,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { FinanceReportsService } from '../application/finance-reports.service.js';
import {
  PaymentWebhooksService,
  type WebhookReceipt,
} from '../application/payment-webhooks.service.js';
import { PaymentsService } from '../application/payments.service.js';
import { IdempotencyKey } from './idempotency-key.decorator.js';

const uuid = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);
const KEYED = {
  name: 'Idempotency-Key',
  required: true,
  description: 'A value unique to this attempt. Sending the same request again does nothing new.',
};
const moneyLimit = (name: string) => RateLimit({ name, limit: 60, windowSeconds: 60, by: 'user' });

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermissions('payments.read')
  @ApiOperation({ summary: 'Payments, newest first.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(paymentQuerySchema)) query: PaymentQuery,
  ) {
    const { items, pagination } = await this.payments.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('config')
  @RequirePermissions('payments.read')
  @ApiOperation({ summary: 'Which ways of paying this deployment offers.' })
  config(): PaymentConfig {
    return this.payments.config();
  }

  @Get(':id')
  @RequirePermissions('payments.read')
  @ApiOperation({ summary: 'One payment, with what it paid for.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', uuid()) id: string,
  ): Promise<PaymentInfo> {
    return this.payments.get(principal, id);
  }

  @Post()
  @RequirePermissions('payments.record')
  @moneyLimit('payment-record')
  @ApiHeader(KEYED)
  @ApiOperation({ summary: 'Record a payment for a booking, or start an online one.' })
  record(
    @CurrentPrincipal() principal: Principal,
    @IdempotencyKey() key: string,
    @Body(body(paymentCreateSchema)) input: PaymentCreateInput,
  ): Promise<PaymentInfo> {
    return this.payments.record(principal, key, input);
  }

  @Post(':id/verify')
  @HttpCode(200)
  @RequirePermissions('payments.verify')
  @ApiOperation({ summary: 'Confirm a bank transfer or e-wallet payment.' })
  verify(
    @CurrentPrincipal() principal: Principal,
    @Param('id', uuid()) id: string,
    @Body(body(paymentVerifySchema)) input: PaymentVerifyInput,
  ): Promise<PaymentInfo> {
    return this.payments.verify(principal, id, input);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('payments.verify')
  @ApiOperation({ summary: 'Mark a payment that never arrived.' })
  reject(
    @CurrentPrincipal() principal: Principal,
    @Param('id', uuid()) id: string,
    @Body(body(paymentRejectSchema)) input: PaymentRejectInput,
  ): Promise<PaymentInfo> {
    return this.payments.reject(principal, id, input);
  }

  @Post(':id/receipt')
  @HttpCode(200)
  @RequirePermissions('payments.read')
  @ApiOperation({
    summary: 'The numbered acknowledgment of a payment. Issued once; asking again returns it.',
  })
  receipt(
    @CurrentPrincipal() principal: Principal,
    @Param('id', uuid()) id: string,
  ): Promise<ReceiptInfo> {
    return this.payments.receipt(principal, id);
  }
}

@ApiTags('Payments')
@Controller('refunds')
export class RefundsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermissions('payments.read')
  @ApiOperation({ summary: 'Refunds, newest first.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(refundQuerySchema)) query: RefundQuery,
  ) {
    const { items, pagination } = await this.payments.refunds(principal, query);
    return withMeta(items, { pagination });
  }

  @Post()
  @RequirePermissions('payments.refund')
  @moneyLimit('refund-create')
  @ApiHeader(KEYED)
  @ApiOperation({ summary: 'Pay back part of a payment, or deposit that is still held.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @IdempotencyKey() key: string,
    @Body(body(refundCreateSchema)) input: RefundCreateInput,
  ): Promise<RefundInfo> {
    return this.payments.refund(principal, key, input);
  }
}

@ApiTags('Payments')
@Controller('bookings')
export class BookingFinanceController {
  constructor(private readonly payments: PaymentsService) {}

  @Get(':id/finance')
  @RequirePermissions('payments.read')
  @ApiOperation({ summary: 'What a booking owes, what has been paid, and its deposit.' })
  finance(
    @CurrentPrincipal() principal: Principal,
    @Param('id', uuid()) id: string,
  ): Promise<BookingFinance> {
    return this.payments.finance(principal, id);
  }

  @Post(':id/deposit/deduct')
  @HttpCode(200)
  @RequirePermissions('payments.refund')
  @moneyLimit('deposit-deduct')
  @ApiHeader(KEYED)
  @ApiOperation({ summary: 'Apply part of the deposit held to something the customer owes.' })
  deduct(
    @CurrentPrincipal() principal: Principal,
    @IdempotencyKey() key: string,
    @Param('id', uuid()) id: string,
    @Body(body(depositDeductSchema)) input: DepositDeductInput,
  ): Promise<BookingFinance> {
    return this.payments.deduct(principal, key, id, input);
  }
}

@ApiTags('Finance')
@Controller('finance')
export class FinanceController {
  constructor(private readonly reports: FinanceReportsService) {}

  @Get('summary')
  @RequirePermissions('finance.read')
  @ApiOperation({
    summary: 'Collections, income, deposits, refunds and what is owed, for a period.',
  })
  summary(
    @CurrentPrincipal() principal: Principal,
    @Query(body(financeSummaryQuerySchema)) query: FinanceSummaryQuery,
  ): Promise<FinanceSummary> {
    return this.reports.summary(principal, query);
  }

  @Get('outstanding')
  @RequirePermissions('finance.read')
  @ApiOperation({ summary: 'Bookings that still owe something.' })
  async outstanding(
    @CurrentPrincipal() principal: Principal,
    @Query(body(outstandingQuerySchema)) query: OutstandingQuery,
  ) {
    const { items, pagination } = await this.reports.outstanding(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('ledger')
  @RequirePermissions('finance.read')
  @ApiOperation({ summary: 'Ledger entries, newest first.' })
  async ledger(
    @CurrentPrincipal() principal: Principal,
    @Query(body(ledgerQuerySchema)) query: LedgerQuery,
  ) {
    const { items, pagination } = await this.reports.ledger(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('trial-balance')
  @RequirePermissions('finance.read')
  @ApiOperation({ summary: 'Total debits and credits per account.' })
  trialBalance(
    @CurrentPrincipal() principal: Principal,
    @Query(body(ledgerQuerySchema)) query: LedgerQuery,
  ): Promise<TrialBalance> {
    return this.reports.trialBalance(principal, query);
  }
}

@ApiTags('Payments')
@Controller('webhooks/payments')
export class PaymentWebhooksController {
  constructor(private readonly webhooks: PaymentWebhooksService) {}

  @Post(':provider')
  @Public()
  @HttpCode(200)
  @RateLimit({ name: 'payment-webhook', limit: 600, windowSeconds: 60, by: 'ip' })
  @ApiOperation({
    summary: 'Notifications from the payment gateway. Accepted only with a valid signature.',
  })
  receive(
    @Param('provider') provider: string,
    @Req() request: RawBodyRequest<Request>,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<WebhookReceipt> {
    return this.webhooks.receive(provider, request.rawBody, headers);
  }
}
