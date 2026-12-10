import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AvailabilityInfo,
  BlockInfo,
  BookingDetail,
  DaySlots,
  TimelineInfo,
} from '@rentflow/types';
import {
  availabilityQuerySchema,
  blockQuerySchema,
  blockSchema,
  bookingCreateSchema,
  bookingDecisionSchema,
  bookingNoteSchema,
  bookingQuerySchema,
  bookingRescheduleSchema,
  idParamSchema,
  slotsQuerySchema,
  timelineQuerySchema,
  type AvailabilityQuery,
  type BlockInput,
  type BlockQuery,
  type BookingCreateInput,
  type BookingDecisionInput,
  type BookingNoteInput,
  type BookingQuery,
  type BookingRescheduleInput,
  type SlotsQuery,
  type TimelineQuery,
} from '@rentflow/validation';
import type { ZodType } from 'zod';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { AvailabilityService } from '../application/availability.service.js';
import { BookingsService } from '../application/bookings.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

@ApiTags('Bookings')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @RequirePermissions('bookings.read')
  @ApiOperation({
    summary: 'Bookings, with search and filters. Give `from` and `to` for a calendar window.',
  })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(bookingQuerySchema)) query: BookingQuery,
  ) {
    const { items, pagination } = await this.bookings.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Post()
  @RequirePermissions('bookings.create')
  @RateLimit({ name: 'bookings.create', limit: 60, windowSeconds: 60, by: 'user' })
  @ApiOperation({
    summary:
      'Create a booking, or a repeating series. Units are set aside in the same transaction; 409 when they are not free.',
  })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(bookingCreateSchema)) input: BookingCreateInput,
  ): Promise<BookingDetail> {
    return this.bookings.create(principal, input);
  }

  @Get(':id')
  @RequirePermissions('bookings.read')
  @ApiOperation({
    summary: 'One booking with its items, stored prices, units, history, and notes.',
  })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
  ): Promise<BookingDetail> {
    return this.bookings.get(principal, bookingId);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Confirm or approve a pending booking.' })
  confirm(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingDecisionSchema)) input: BookingDecisionInput,
  ): Promise<BookingDetail> {
    return this.bookings.confirm(principal, bookingId, input.reason);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Reject a pending booking and release its units.' })
  reject(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingDecisionSchema)) input: BookingDecisionInput,
  ): Promise<BookingDetail> {
    return this.bookings.reject(principal, bookingId, input.reason);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Cancel a pending or confirmed booking and release its units.' })
  cancel(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingDecisionSchema)) input: BookingDecisionInput,
  ): Promise<BookingDetail> {
    return this.bookings.cancel(principal, bookingId, input.reason);
  }

  @Post(':id/no-show')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Mark a confirmed booking whose customer did not come.' })
  noShow(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingDecisionSchema)) input: BookingDecisionInput,
  ): Promise<BookingDetail> {
    return this.bookings.noShow(principal, bookingId, input.reason);
  }

  @Post(':id/reschedule')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({
    summary: 'Move a booking to another period. It is priced and allocated again; 409 if not free.',
  })
  reschedule(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingRescheduleSchema)) input: BookingRescheduleInput,
  ): Promise<BookingDetail> {
    return this.bookings.reschedule(principal, bookingId, input);
  }

  @Post(':id/notes')
  @RequirePermissions('bookings.create')
  @ApiOperation({ summary: 'Add an internal note to a booking.' })
  addNote(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) bookingId: string,
    @Body(body(bookingNoteSchema)) input: BookingNoteInput,
  ): Promise<BookingDetail> {
    return this.bookings.addNote(principal, bookingId, input.body);
  }
}

@ApiTags('Availability')
@Controller('availability')
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @RequirePermissions('bookings.read')
  @RateLimit({ name: 'availability.check', limit: 240, windowSeconds: 60, by: 'user' })
  @ApiOperation({ summary: 'How many units of a product are free at a branch for a period.' })
  check(
    @CurrentPrincipal() principal: Principal,
    @Query(body(availabilityQuerySchema)) query: AvailabilityQuery,
  ): Promise<AvailabilityInfo> {
    return this.availability.check(principal, query);
  }

  @Get('slots')
  @RequirePermissions('bookings.read')
  @ApiOperation({ summary: 'The bookable slots of one day for each resource of a product.' })
  slots(
    @CurrentPrincipal() principal: Principal,
    @Query(body(slotsQuerySchema)) query: SlotsQuery,
  ): Promise<DaySlots> {
    return this.availability.slots(principal, query);
  }

  @Get('timeline')
  @RequirePermissions('bookings.read')
  @ApiOperation({
    summary: 'Each asset, resource, and stock row of a branch with what occupies it.',
  })
  timeline(
    @CurrentPrincipal() principal: Principal,
    @Query(body(timelineQuerySchema)) query: TimelineQuery,
  ): Promise<TimelineInfo> {
    return this.availability.timeline(principal, query);
  }

  @Get('blocks')
  @RequirePermissions('bookings.read')
  @ApiOperation({ summary: 'Blocked time that has not ended yet.' })
  listBlocks(
    @CurrentPrincipal() principal: Principal,
    @Query(body(blockQuerySchema)) query: BlockQuery,
  ): Promise<BlockInfo[]> {
    return this.availability.listBlocks(principal, query);
  }

  @Post('blocks')
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Take an asset or resource out of booking for a time.' })
  createBlock(
    @CurrentPrincipal() principal: Principal,
    @Body(body(blockSchema)) input: BlockInput,
  ): Promise<BlockInfo> {
    return this.availability.createBlock(principal, input);
  }

  @Delete('blocks/:id')
  @HttpCode(204)
  @RequirePermissions('bookings.manage')
  @ApiOperation({ summary: 'Remove blocked time.' })
  removeBlock(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) blockId: string,
  ): Promise<void> {
    return this.availability.removeBlock(principal, blockId);
  }
}
