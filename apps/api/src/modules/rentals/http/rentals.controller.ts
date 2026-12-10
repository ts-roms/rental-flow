import type { ZodType } from 'zod';
import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CONTRACT_FIELDS,
  type CheckOutReadiness,
  type ContractInfo,
  type ContractTemplateInfo,
  type RentalDetail,
  type ReturnPreview,
} from '@rentflow/types';
import {
  chargeWaiveSchema,
  checkInSchema,
  checkOutSchema,
  contractAcknowledgeSchema,
  contractIssueSchema,
  contractTemplateSchema,
  idParamSchema,
  rentalChargeSchema,
  rentalExtendSchema,
  rentalQuerySchema,
  returnPreviewQuerySchema,
  type ChargeWaiveInput,
  type CheckInInput,
  type CheckOutInput,
  type ContractAcknowledgeInput,
  type ContractIssueInput,
  type ContractTemplateInput,
  type RentalChargeInput,
  type RentalExtendInput,
  type RentalQuery,
  type ReturnPreviewQuery,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { CurrentPrincipal, RequirePermissions } from '../../../common/security/decorators.js';
import { ContractsService } from '../application/contracts.service.js';
import { RentalsService } from '../application/rentals.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

@ApiTags('Rentals')
@Controller('rentals')
export class RentalsController {
  constructor(private readonly rentals: RentalsService) {}

  @Get()
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'Rentals: out, overdue, or returned.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(rentalQuerySchema)) query: RentalQuery,
  ) {
    const { items, pagination } = await this.rentals.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Post()
  @RequirePermissions('rentals.process')
  @ApiOperation({ summary: 'Hand a confirmed booking over to the customer.' })
  checkOut(
    @CurrentPrincipal() principal: Principal,
    @Body(body(checkOutSchema)) input: CheckOutInput,
  ): Promise<RentalDetail> {
    return this.rentals.checkOut(principal, input);
  }

  @Get(':id')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'One rental with its inspections, charges, and extensions.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
  ): Promise<RentalDetail> {
    return this.rentals.get(principal, rentalId);
  }

  @Post(':id/extend')
  @HttpCode(200)
  @RequirePermissions('rentals.manage')
  @ApiOperation({ summary: 'Move the return time later, if the units are free.' })
  extend(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
    @Body(body(rentalExtendSchema)) input: RentalExtendInput,
  ): Promise<RentalDetail> {
    return this.rentals.extend(principal, rentalId, input);
  }

  @Get(':id/return-preview')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'The late fee a return would bring.' })
  returnPreview(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
    @Query(body(returnPreviewQuerySchema)) query: ReturnPreviewQuery,
  ): Promise<ReturnPreview> {
    return this.rentals.returnPreview(principal, rentalId, query.returnedAt);
  }

  @Post(':id/check-in')
  @HttpCode(200)
  @RequirePermissions('rentals.process')
  @ApiOperation({ summary: 'Take the rental back, with inspections and charges.' })
  checkIn(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
    @Body(body(checkInSchema)) input: CheckInInput,
  ): Promise<RentalDetail> {
    return this.rentals.checkIn(principal, rentalId, input);
  }

  @Post(':id/charges')
  @RequirePermissions('rentals.manage')
  @ApiOperation({ summary: 'Add a charge to a rental.' })
  addCharge(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
    @Body(body(rentalChargeSchema)) input: RentalChargeInput,
  ): Promise<RentalDetail> {
    return this.rentals.addCharge(principal, rentalId, input);
  }

  @Post(':id/charges/:chargeId/waive')
  @HttpCode(200)
  @RequirePermissions('rentals.manage')
  @ApiOperation({ summary: 'Waive a charge, with a reason.' })
  waiveCharge(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) rentalId: string,
    @Param('chargeId', id()) chargeId: string,
    @Body(body(chargeWaiveSchema)) input: ChargeWaiveInput,
  ): Promise<RentalDetail> {
    return this.rentals.waiveCharge(principal, rentalId, chargeId, input);
  }
}

@ApiTags('Rentals')
@Controller('bookings/:id')
export class BookingRentalController {
  constructor(
    private readonly rentals: RentalsService,
    private readonly contracts: ContractsService,
  ) {}

  @Get('check-out')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'Whether a booking is ready to hand over, and what is in the way.' })
  readiness(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
  ): Promise<CheckOutReadiness> {
    return this.rentals.readiness(principal, bookingId);
  }

  @Get('contracts')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'Agreements issued for a booking.' })
  list(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
  ): Promise<ContractInfo[]> {
    return this.contracts.listForBooking(principal, bookingId);
  }

  @Post('contracts')
  @RequirePermissions('rentals.process')
  @ApiOperation({ summary: 'Generate the rental agreement for a booking as a PDF.' })
  issue(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(contractIssueSchema)) input: ContractIssueInput,
  ): Promise<ContractInfo> {
    return this.contracts.issue(principal, bookingId, input);
  }
}

@ApiTags('Contracts')
@Controller()
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Post('contracts/:id/acknowledge')
  @HttpCode(200)
  @RequirePermissions('rentals.process')
  @ApiOperation({
    summary: 'Record that the customer accepted the agreement. Not an electronic signature.',
  })
  acknowledge(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) contractId: string,
    @Body(body(contractAcknowledgeSchema)) input: ContractAcknowledgeInput,
  ): Promise<ContractInfo> {
    return this.contracts.acknowledge(principal, contractId, input);
  }

  @Get('contract-templates')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'Agreement wording, every version, newest first.' })
  templates(): Promise<ContractTemplateInfo[]> {
    return this.contracts.templates();
  }

  @Get('contract-templates/fields')
  @RequirePermissions('rentals.read')
  @ApiOperation({ summary: 'The placeholders the agreement wording may use.' })
  fields() {
    return CONTRACT_FIELDS;
  }

  @Put('contract-templates')
  @RequirePermissions('contracts.manage')
  @ApiOperation({ summary: 'Save new agreement wording as the next version.' })
  saveTemplate(
    @CurrentPrincipal() principal: Principal,
    @Body(body(contractTemplateSchema)) input: ContractTemplateInput,
  ): Promise<ContractTemplateInfo> {
    return this.contracts.saveTemplate(principal, input);
  }
}
