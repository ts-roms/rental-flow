import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ContractsService } from './application/contracts.service.js';
import { RentalsService } from './application/rentals.service.js';
import {
  BookingRentalController,
  ContractsController,
  RentalsController,
} from './http/rentals.controller.js';

@Module({
  imports: [PricingModule, DocumentsModule],
  controllers: [RentalsController, BookingRentalController, ContractsController],
  providers: [RentalsService, ContractsService],
})
export class RentalsModule {}
