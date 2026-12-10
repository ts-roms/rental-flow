import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CustomerInfo } from '@rentflow/types';
import {
  customerQuerySchema,
  customerSchema,
  idParamSchema,
  type CustomerInput,
  type CustomerQuery,
} from '@rentflow/validation';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { RequirePermissions } from '../../../common/security/decorators.js';
import { CustomersService } from '../application/customers.service.js';

const id = () => new ZodValidationPipe(idParamSchema);

@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'Customers, with search by name, email, or phone.' })
  async list(@Query(new ZodValidationPipe(customerQuerySchema)) query: CustomerQuery) {
    const { items, pagination } = await this.customers.list(query);
    return withMeta(items, { pagination });
  }

  @Get(':id')
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'One customer.' })
  get(@Param('id', id()) customerId: string): Promise<CustomerInfo> {
    return this.customers.get(customerId);
  }

  @Post()
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Add a customer.' })
  create(@Body(new ZodValidationPipe(customerSchema)) input: CustomerInput): Promise<CustomerInfo> {
    return this.customers.create(input);
  }

  @Put(':id')
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Change a customer, including blocking or archiving them.' })
  update(
    @Param('id', id()) customerId: string,
    @Body(new ZodValidationPipe(customerSchema)) input: CustomerInput,
  ): Promise<CustomerInfo> {
    return this.customers.update(customerId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Delete a customer who has no bookings.' })
  remove(@Param('id', id()) customerId: string): Promise<void> {
    return this.customers.remove(customerId);
  }
}
