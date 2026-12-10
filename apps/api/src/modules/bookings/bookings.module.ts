import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { AvailabilityService } from './application/availability.service.js';
import { BookingsService } from './application/bookings.service.js';
import { AvailabilityController, BookingsController } from './http/bookings.controller.js';

@Module({
  imports: [PricingModule],
  controllers: [BookingsController, AvailabilityController],
  providers: [BookingsService, AvailabilityService],
  exports: [BookingsService, AvailabilityService],
})
export class BookingsModule {}
