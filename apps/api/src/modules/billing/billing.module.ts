import { Module } from '@nestjs/common';
import { BillingService } from './application/billing.service.js';
import { BillingController } from './http/billing.controller.js';

@Module({ controllers: [BillingController], providers: [BillingService] })
export class BillingModule {}
