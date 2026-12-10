import { Module } from '@nestjs/common';
import { CustomersService } from './application/customers.service.js';
import { CustomersController } from './http/customers.controller.js';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
