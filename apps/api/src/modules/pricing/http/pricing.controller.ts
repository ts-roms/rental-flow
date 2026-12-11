import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AddOnInfo,
  BlackoutInfo,
  DiscountCodeInfo,
  EffectiveRentalRules,
  PricingRuleInfo,
  QuoteInfo,
  RateInfo,
  RentalRuleSetInfo,
} from '@rentflow/types';
import {
  addOnQuerySchema,
  addOnSchema,
  blackoutSchema,
  discountCodeSchema,
  effectiveRulesQuerySchema,
  idParamSchema,
  pricingRuleQuerySchema,
  pricingRuleSchema,
  productRatesSchema,
  quoteSchema,
  rentalRuleSetSchema,
  type AddOnInput,
  type AddOnQuery,
  type BlackoutInput,
  type DiscountCodeInput,
  type EffectiveRulesQuery,
  type PricingRuleInput,
  type PricingRuleQuery,
  type ProductRatesInput,
  type QuoteInput,
  type RentalRuleSetInput,
} from '@rentflow/validation';
import type { ZodType } from 'zod';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { PricingConfigService } from '../application/pricing-config.service.js';
import { QuoteService } from '../application/quote.service.js';
import { RentalRulesService } from '../application/rental-rules.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

@ApiTags('Pricing')
@Controller('products/:id/rates')
export class RatesController {
  constructor(private readonly config: PricingConfigService) {}

  @Get()
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'The rates of a product.' })
  list(@Param('id', id()) productId: string): Promise<RateInfo[]> {
    return this.config.listRates(productId);
  }

  @Put()
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Replace every rate of a product.' })
  replace(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Body(body(productRatesSchema)) input: ProductRatesInput,
  ): Promise<RateInfo[]> {
    return this.config.replaceRates(principal, productId, input);
  }
}

@ApiTags('Pricing')
@Controller('pricing-rules')
export class PricingRulesController {
  constructor(private readonly config: PricingConfigService) {}

  @Get()
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'Pricing rules, optionally only those that apply to a product.' })
  list(@Query(body(pricingRuleQuerySchema)) query: PricingRuleQuery): Promise<PricingRuleInfo[]> {
    return this.config.listRules(query);
  }

  @Post()
  @RequireFeature('pricing_rules')
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Add a pricing rule.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(pricingRuleSchema)) input: PricingRuleInput,
  ): Promise<PricingRuleInfo> {
    return this.config.createRule(principal, input);
  }

  @Put(':id')
  @RequireFeature('pricing_rules')
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Change a pricing rule.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) ruleId: string,
    @Body(body(pricingRuleSchema)) input: PricingRuleInput,
  ): Promise<PricingRuleInfo> {
    return this.config.updateRule(principal, ruleId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Delete a pricing rule.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) ruleId: string) {
    return this.config.removeRule(principal, ruleId);
  }
}

@ApiTags('Pricing')
@Controller('add-ons')
export class AddOnsController {
  constructor(private readonly config: PricingConfigService) {}

  @Get()
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'Add-ons and fees, optionally only those offered with a product.' })
  list(@Query(body(addOnQuerySchema)) query: AddOnQuery): Promise<AddOnInfo[]> {
    return this.config.listAddOns(query);
  }

  @Post()
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Add an add-on or fee.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(addOnSchema)) input: AddOnInput,
  ): Promise<AddOnInfo> {
    return this.config.createAddOn(principal, input);
  }

  @Put(':id')
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Change an add-on or fee.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) addOnId: string,
    @Body(body(addOnSchema)) input: AddOnInput,
  ): Promise<AddOnInfo> {
    return this.config.updateAddOn(principal, addOnId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Delete an add-on or fee.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) addOnId: string) {
    return this.config.removeAddOn(principal, addOnId);
  }
}

@ApiTags('Pricing')
@Controller('discount-codes')
export class DiscountCodesController {
  constructor(private readonly config: PricingConfigService) {}

  @Get()
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Discount codes. Codes are secrets, so listing needs pricing.manage.' })
  list(): Promise<DiscountCodeInfo[]> {
    return this.config.listDiscounts();
  }

  @Post()
  @RequireFeature('pricing_rules')
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Add a discount code.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(discountCodeSchema)) input: DiscountCodeInput,
  ): Promise<DiscountCodeInfo> {
    return this.config.createDiscount(principal, input);
  }

  @Put(':id')
  @RequireFeature('pricing_rules')
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Change a discount code.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) discountId: string,
    @Body(body(discountCodeSchema)) input: DiscountCodeInput,
  ): Promise<DiscountCodeInfo> {
    return this.config.updateDiscount(principal, discountId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Delete a discount code that was never used.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) discountId: string) {
    return this.config.removeDiscount(principal, discountId);
  }
}

@ApiTags('Rental rules')
@Controller('rental-rules')
export class RentalRulesController {
  constructor(private readonly rules: RentalRulesService) {}

  @Get()
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'Every rule set: the business default, per category, per product.' })
  list(): Promise<RentalRuleSetInfo[]> {
    return this.rules.list();
  }

  @Get('effective')
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'The rules that apply to a product after inheritance.' })
  effective(
    @Query(body(effectiveRulesQuerySchema)) query: EffectiveRulesQuery,
  ): Promise<EffectiveRentalRules> {
    return this.rules.effective(query.productId);
  }

  @Put()
  @RequirePermissions('pricing.manage')
  @ApiOperation({
    summary: 'Create or replace the rule set of the business, a category, or a product.',
  })
  save(
    @CurrentPrincipal() principal: Principal,
    @Body(body(rentalRuleSetSchema)) input: RentalRuleSetInput,
  ): Promise<RentalRuleSetInfo> {
    return this.rules.save(principal, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Remove a rule set so its scope inherits again.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) setId: string) {
    return this.rules.remove(principal, setId);
  }
}

@ApiTags('Rental rules')
@Controller('blackout-dates')
export class BlackoutDatesController {
  constructor(private readonly rules: RentalRulesService) {}

  @Get()
  @RequirePermissions('pricing.read')
  @ApiOperation({ summary: 'Dates on which rentals are not possible.' })
  list(): Promise<BlackoutInfo[]> {
    return this.rules.listBlackouts();
  }

  @Post()
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Block a range of dates.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(blackoutSchema)) input: BlackoutInput,
  ): Promise<BlackoutInfo> {
    return this.rules.createBlackout(principal, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('pricing.manage')
  @ApiOperation({ summary: 'Remove a blackout.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) blackoutId: string) {
    return this.rules.removeBlackout(principal, blackoutId);
  }
}

@ApiTags('Pricing')
@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuoteService) {}

  @Post()
  @HttpCode(200)
  @RequirePermissions('pricing.read')
  // A quote can test a discount code, so guessing codes is slowed down.
  @RateLimit({ name: 'quotes', limit: 120, windowSeconds: 60, by: 'user' })
  @ApiOperation({
    summary: 'Price a rental and check it against the rental rules. Changes nothing.',
  })
  quote(
    @CurrentPrincipal() principal: Principal,
    @Body(body(quoteSchema)) input: QuoteInput,
  ): Promise<QuoteInfo> {
    return this.quotes.quote(principal, input);
  }
}
