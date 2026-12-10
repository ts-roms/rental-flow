import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { InboxSummary, PortalProfile } from '@rentflow/types';
import {
  customerNotificationChoiceSchema,
  idParamSchema,
  inboxQuerySchema,
  storeSlugParamSchema,
  type CustomerNotificationChoiceInput,
  type InboxQuery,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { CurrentPrincipal } from '../../../common/security/decorators.js';
import { InboxService, type InboxOwner } from '../../notifications/application/inbox.service.js';
import { CustomerAccountsService } from '../application/customer-accounts.service.js';
import { StoreAccess } from '../application/store-access.service.js';

const slugPipe = () => new ZodValidationPipe(storeSlugParamSchema);

/**
 * The customer's own messages from one business, and their choice about
 * reminders. Everything is read through the customer record of the person
 * signed in: there is no way to name another customer.
 */
@ApiTags('Customer portal')
@Controller('portal/:slug')
export class PortalNotificationsController {
  constructor(
    private readonly access: StoreAccess,
    private readonly accounts: CustomerAccountsService,
    private readonly inbox: InboxService,
  ) {}

  private async owner(slug: string, principal: Principal) {
    const store = await this.access.resolve(slug);
    const customer = await this.access.requireCustomer(store, principal.userId);
    const owner: InboxOwner = {
      audience: 'CUSTOMER',
      userId: principal.userId,
      customerId: customer.id,
    };
    return { store, owner };
  }

  @Get('notifications')
  @ApiOperation({ summary: 'Your messages from this business, newest first.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(inboxQuerySchema)) query: InboxQuery,
  ) {
    const { store, owner } = await this.owner(slug, principal);
    const { items, pagination } = await this.inbox.listFor(store.id, owner, query);
    return withMeta(items, { pagination });
  }

  @Get('notifications/summary')
  @ApiOperation({ summary: 'How many of them are unread.' })
  async summary(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<InboxSummary> {
    const { store, owner } = await this.owner(slug, principal);
    return this.inbox.summaryFor(store.id, owner);
  }

  @Post('notifications/read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark every message as read.' })
  async readAll(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<InboxSummary> {
    const { store, owner } = await this.owner(slug, principal);
    return this.inbox.markReadFor(store.id, owner, null);
  }

  @Post('notifications/:id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one message as read.' })
  async read(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', new ZodValidationPipe(idParamSchema)) id: string,
  ): Promise<InboxSummary> {
    const { store, owner } = await this.owner(slug, principal);
    return this.inbox.markReadFor(store.id, owner, id);
  }

  @Put('notification-choice')
  @ApiOperation({ summary: 'Choose whether to get reminders by email and by text message.' })
  async choose(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(customerNotificationChoiceSchema))
    input: CustomerNotificationChoiceInput,
  ): Promise<PortalProfile> {
    return this.accounts.setNotificationChoice(await this.access.resolve(slug), principal, input);
  }
}
