import { Module } from '@nestjs/common';
import { PricingConfigService } from './application/pricing-config.service.js';
import { QuoteService } from './application/quote.service.js';
import { RentalRulesService } from './application/rental-rules.service.js';
import {
  AddOnsController,
  BlackoutDatesController,
  DiscountCodesController,
  PricingRulesController,
  QuotesController,
  RatesController,
  RentalRulesController,
} from './http/pricing.controller.js';

@Module({
  controllers: [
    RatesController,
    PricingRulesController,
    AddOnsController,
    DiscountCodesController,
    RentalRulesController,
    BlackoutDatesController,
    QuotesController,
  ],
  providers: [PricingConfigService, RentalRulesService, QuoteService],
  exports: [QuoteService],
})
export class PricingModule {}
