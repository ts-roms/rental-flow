import { Module } from '@nestjs/common';
import { BillingService } from './application/billing.service.js';
import { BillingController, PublicPlansController } from './http/billing.controller.js';

@Module({ controllers: [BillingController, PublicPlansController], providers: [BillingService] })
export class BillingModule {}
