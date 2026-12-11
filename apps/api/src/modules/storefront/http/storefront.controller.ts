import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AuthContext,
  CustomerRequestInfo,
  DownloadLink,
  PortalBookingDetail,
  PortalCheckout,
  PortalDashboard,
  PortalProfile,
  PortalRequest,
  PortalSession,
  StoreAvailability,
  StoreCalendar,
  StoreDaySlots,
  StoreImageInfo,
  StoreImageTicket,
  StoreInfo,
  StoreProductDetail,
  StoreQuote,
  StorefrontSettings,
  TenantDomainInfo,
} from '@rentflow/types';
import {
  customerJoinSchema,
  customerRegisterSchema,
  customerRequestAnswerSchema,
  customerRequestQuerySchema,
  hostQuerySchema,
  idParamSchema,
  onlineBookingSchema,
  portalAddressSchema,
  portalBookingQuerySchema,
  portalCancelSchema,
  portalProfileSchema,
  portalRequestSchema,
  productSlugParamSchema,
  storeAvailabilityQuerySchema,
  storeCalendarQuerySchema,
  storeImageQuerySchema,
  storeImageUpdateSchema,
  storeImageUploadSchema,
  storeProductQuerySchema,
  storeQuoteSchema,
  storeSlotsQuerySchema,
  storeSlugParamSchema,
  storefrontSettingsSchema,
  tenantDomainSchema,
  type CustomerJoinInput,
  type CustomerRegisterInput,
  type CustomerRequestAnswerInput,
  type CustomerRequestQuery,
  type HostQuery,
  type OnlineBookingInput,
  type PortalAddressInput,
  type PortalBookingQuery,
  type PortalCancelInput,
  type PortalProfileInput,
  type PortalRequestInput,
  type StoreAvailabilityQuery,
  type StoreCalendarQuery,
  type StoreImageQuery,
  type StoreImageUpdateInput,
  type StoreImageUploadInput,
  type StoreProductQuery,
  type StoreQuoteInput,
  type StoreSlotsQuery,
  type StorefrontSettingsInput,
  type TenantDomainInput,
} from '@rentflow/validation';
import type { Response } from 'express';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { setAuthCookies } from '../../../common/security/cookies.js';
import {
  CurrentPrincipal,
  Public,
  RateLimit,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { IdempotencyKey } from '../../payments/http/idempotency-key.decorator.js';
import { CustomerAccountsService } from '../application/customer-accounts.service.js';
import { CustomerRequestsService } from '../application/customer-requests.service.js';
import { PortalService } from '../application/portal.service.js';
import { StoreAccess, storeNotFound, type Store } from '../application/store-access.service.js';
import { StoreAvailabilityService } from '../application/store-availability.service.js';
import { StoreCatalogService } from '../application/store-catalog.service.js';
import { StorefrontAdminService } from '../application/storefront-admin.service.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

const id = () => new ZodValidationPipe(idParamSchema);
const slugPipe = () => new ZodValidationPipe(storeSlugParamSchema);

/** Reads of the public site: generous, but not free to hammer. */
const browsing = (name: string, limit = 240) =>
  RateLimit({ name: `store-${name}`, by: 'ip', limit, windowSeconds: MINUTE });

// ---------------------------------------------------------------------------
// What the business sets up
// ---------------------------------------------------------------------------

@ApiTags('Storefront')
@Controller('storefront')
export class StorefrontAdminController {
  constructor(private readonly storefront: StorefrontAdminService) {}

  @Get('settings')
  @RequirePermissions('settings.read')
  @ApiOperation({ summary: 'The public site: whether it is on, its wording, and what it lacks.' })
  settings(): Promise<StorefrontSettings> {
    return this.storefront.settings();
  }

  @Put('settings')
  @RequireFeature('public_site')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Switch the public site on or off and change its wording.' })
  updateSettings(
    @Body(new ZodValidationPipe(storefrontSettingsSchema)) input: StorefrontSettingsInput,
  ): Promise<StorefrontSettings> {
    return this.storefront.updateSettings(input);
  }

  @Post('images')
  @RequireFeature('public_site')
  @RequirePermissions('tenant.read')
  @ApiOperation({
    summary:
      'Reserve a place for a logo, banner, or product picture and get the link to send it to. Needs settings.manage or catalog.manage, by kind.',
  })
  requestImage(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(storeImageUploadSchema)) input: StoreImageUploadInput,
  ): Promise<StoreImageTicket> {
    return this.storefront.requestImageUpload(principal, input);
  }

  @Post('images/:id/complete')
  @HttpCode(200)
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Confirm that a picture arrived, and publish it.' })
  completeImage(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) imageId: string,
  ): Promise<StoreImageInfo> {
    return this.storefront.completeImage(principal, imageId);
  }

  @Get('images')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'The pictures of one product.' })
  images(
    @Query(new ZodValidationPipe(storeImageQuerySchema)) query: StoreImageQuery,
  ): Promise<StoreImageInfo[]> {
    return this.storefront.productImages(query.productId);
  }

  @Put('images/:id')
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Change the description or position of a picture.' })
  updateImage(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) imageId: string,
    @Body(new ZodValidationPipe(storeImageUpdateSchema)) input: StoreImageUpdateInput,
  ): Promise<StoreImageInfo> {
    return this.storefront.updateImage(principal, imageId, input);
  }

  @Delete('images/:id')
  @HttpCode(204)
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Remove a picture.' })
  removeImage(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) imageId: string,
  ): Promise<void> {
    return this.storefront.removeImage(principal, imageId);
  }

  @Get('domains')
  @RequirePermissions('settings.read')
  @ApiOperation({ summary: 'Domains of the business that show its public site.' })
  domains(): Promise<TenantDomainInfo[]> {
    return this.storefront.domains();
  }

  @Post('domains')
  @RequirePermissions('settings.manage')
  @RequireFeature('custom_domain')
  @ApiOperation({ summary: 'Add a domain. It is used once its DNS record has been verified.' })
  addDomain(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(tenantDomainSchema)) input: TenantDomainInput,
  ): Promise<TenantDomainInfo> {
    return this.storefront.addDomain(principal, input);
  }

  @Post('domains/:id/verify')
  @HttpCode(200)
  @RequirePermissions('settings.manage')
  @RequireFeature('custom_domain')
  @RateLimit({ name: 'domain-verify', by: 'user', limit: 20, windowSeconds: 10 * MINUTE })
  @ApiOperation({ summary: 'Look for the DNS record that proves control of a domain.' })
  verifyDomain(@Param('id', id()) domainId: string): Promise<TenantDomainInfo> {
    return this.storefront.verifyDomain(domainId);
  }

  @Delete('domains/:id')
  @HttpCode(204)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Remove a domain.' })
  removeDomain(@Param('id', id()) domainId: string): Promise<void> {
    return this.storefront.removeDomain(domainId);
  }
}

@ApiTags('Customer requests')
@Controller('customer-requests')
export class CustomerRequestsController {
  constructor(private readonly requests: CustomerRequestsService) {}

  @Get()
  @RequirePermissions('bookings.read')
  @ApiOperation({ summary: 'What customers have asked for through the portal.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(customerRequestQuerySchema)) query: CustomerRequestQuery,
  ) {
    const { items, pagination } = await this.requests.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('open-count')
  @RequirePermissions('bookings.read')
  @ApiOperation({ summary: 'How many requests are waiting for an answer.' })
  openCount(@CurrentPrincipal() principal: Principal): Promise<{ open: number }> {
    return this.requests.openCount(principal);
  }

  @Post(':id/answer')
  @HttpCode(200)
  @RequirePermissions('bookings.manage')
  @ApiOperation({
    summary:
      'Answer a request. This records the answer only: change the booking with the usual tools first.',
  })
  answer(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(customerRequestAnswerSchema)) input: CustomerRequestAnswerInput,
  ): Promise<CustomerRequestInfo> {
    return this.requests.answer(principal, requestId, input);
  }
}

// ---------------------------------------------------------------------------
// The public site
// ---------------------------------------------------------------------------

@ApiTags('Public site')
@Controller('store-domains')
export class StoreDomainsController {
  constructor(private readonly access: StoreAccess) {}

  @Get('resolve')
  @Public()
  @browsing('resolve', 600)
  @ApiOperation({ summary: 'Which business a verified custom domain belongs to.' })
  async resolve(
    @Query(new ZodValidationPipe(hostQuerySchema)) query: HostQuery,
  ): Promise<{ slug: string }> {
    const slug = await this.access.slugForHost(query.host);
    if (!slug) throw storeNotFound();
    return { slug };
  }
}

@ApiTags('Public site')
@Controller('store/:slug')
export class StoreController {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly access: StoreAccess,
    private readonly catalog: StoreCatalogService,
    private readonly availabilityService: StoreAvailabilityService,
    private readonly accounts: CustomerAccountsService,
  ) {}

  @Get()
  @Public()
  @browsing('info')
  @ApiOperation({ summary: 'A business as the public sees it: profile, branches, categories.' })
  async info(@Param('slug', slugPipe()) slug: string): Promise<StoreInfo> {
    return this.catalog.info(await this.access.resolve(slug));
  }

  @Get('products')
  @Public()
  @browsing('products')
  @ApiOperation({ summary: 'Products on offer, with search, category, branch and sorting.' })
  async products(
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(storeProductQuerySchema)) query: StoreProductQuery,
  ) {
    const { items, pagination } = await this.catalog.products(
      await this.access.resolve(slug),
      query,
    );
    return withMeta(items, { pagination });
  }

  @Get('products/:productSlug')
  @Public()
  @browsing('product')
  @ApiOperation({ summary: 'One product: description, pictures, prices, extras, rules.' })
  async product(
    @Param('slug', slugPipe()) slug: string,
    @Param('productSlug', new ZodValidationPipe(productSlugParamSchema)) productSlug: string,
  ): Promise<StoreProductDetail> {
    return this.catalog.product(await this.access.resolve(slug), productSlug);
  }

  @Get('images/:id')
  @Public()
  @browsing('image', 1200)
  @ApiOperation({ summary: 'Redirects to a short-lived link for a published picture.' })
  async image(
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) imageId: string,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.catalog.imageUrl(await this.access.resolve(slug), imageId);
    // Browsers may reuse the redirect for a minute; the link behind it lives longer.
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.redirect(302, url);
  }

  @Get('availability')
  @Public()
  @browsing('availability', 120)
  @ApiOperation({ summary: 'Whether a product can be booked for a period, and why not.' })
  async availability(
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(storeAvailabilityQuerySchema)) query: StoreAvailabilityQuery,
  ): Promise<StoreAvailability> {
    return this.availabilityService.availability(await this.access.resolve(slug), query);
  }

  @Get('calendar')
  @Public()
  @browsing('calendar', 60)
  @ApiOperation({ summary: 'One month of a product at a branch, day by day.' })
  async calendar(
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(storeCalendarQuerySchema)) query: StoreCalendarQuery,
  ): Promise<StoreCalendar> {
    return this.availabilityService.calendar(await this.access.resolve(slug), query);
  }

  @Get('slots')
  @Public()
  @browsing('slots', 120)
  @ApiOperation({ summary: 'The bookable slots of one day for a court, room, or similar.' })
  async slots(
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(storeSlotsQuerySchema)) query: StoreSlotsQuery,
  ): Promise<StoreDaySlots> {
    return this.availabilityService.slots(await this.access.resolve(slug), query);
  }

  @Post('quote')
  @Public()
  @HttpCode(200)
  @browsing('quote', 120)
  @ApiOperation({ summary: 'Price a rental. Changes nothing.' })
  async quote(
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(storeQuoteSchema)) input: StoreQuoteInput,
  ): Promise<StoreQuote> {
    return this.availabilityService.quote(await this.access.resolve(slug), input);
  }

  @Post('register')
  @Public()
  @RateLimit({ name: 'store-register', by: 'ip', limit: 10, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Create a customer account with this business, and sign in.' })
  async register(
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(customerRegisterSchema)) input: CustomerRegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthContext> {
    const issued = await this.accounts.register(await this.access.resolve(slug), input);
    setAuthCookies(res, this.env, issued);
    return issued.context;
  }
}

// ---------------------------------------------------------------------------
// The customer's own account. Signed in, but with no role at the business:
// every route works from the customer record of the person signed in.
// ---------------------------------------------------------------------------

@ApiTags('Customer portal')
@Controller('portal/:slug')
export class PortalController {
  constructor(
    private readonly access: StoreAccess,
    private readonly accounts: CustomerAccountsService,
    private readonly portal: PortalService,
  ) {}

  private store(slug: string): Promise<Store> {
    return this.access.resolve(slug);
  }

  @Get('session')
  @ApiOperation({ summary: 'Who is signed in, as this business knows them.' })
  async session(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<PortalSession> {
    return this.accounts.session(await this.store(slug), principal);
  }

  @Post('join')
  @HttpCode(200)
  @RateLimit({ name: 'portal-join', by: 'user', limit: 20, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Become a customer of this business with an existing sign-in.' })
  async join(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(customerJoinSchema)) input: CustomerJoinInput,
  ): Promise<PortalSession> {
    return this.accounts.join(await this.store(slug), principal, input);
  }

  @Post('resend-verification')
  @HttpCode(204)
  @RateLimit({ name: 'portal-resend', by: 'user', limit: 5, windowSeconds: HOUR })
  @ApiOperation({ summary: 'Send the email confirmation link again.' })
  async resendVerification(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<void> {
    await this.accounts.resendVerification(await this.store(slug), principal);
  }

  @Put('profile')
  @ApiOperation({ summary: 'Change your own name and phone number.' })
  async updateProfile(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(portalProfileSchema)) input: PortalProfileInput,
  ): Promise<PortalProfile> {
    return this.accounts.updateProfile(await this.store(slug), principal, input);
  }

  @Post('addresses')
  @ApiOperation({ summary: 'Add an address.' })
  async addAddress(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(portalAddressSchema)) input: PortalAddressInput,
  ): Promise<PortalProfile> {
    return this.accounts.addAddress(await this.store(slug), principal, input);
  }

  @Put('addresses/:id')
  @ApiOperation({ summary: 'Change an address.' })
  async updateAddress(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) addressId: string,
    @Body(new ZodValidationPipe(portalAddressSchema)) input: PortalAddressInput,
  ): Promise<PortalProfile> {
    return this.accounts.updateAddress(await this.store(slug), principal, addressId, input);
  }

  @Delete('addresses/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove an address.' })
  async removeAddress(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) addressId: string,
  ): Promise<PortalProfile> {
    return this.accounts.removeAddress(await this.store(slug), principal, addressId);
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'What is coming up, what is out, and what is owed.' })
  async dashboard(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<PortalDashboard> {
    return this.portal.dashboard(await this.store(slug), principal);
  }

  @Get('bookings')
  @ApiOperation({ summary: 'Your bookings with this business.' })
  async bookings(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Query(new ZodValidationPipe(portalBookingQuerySchema)) query: PortalBookingQuery,
  ) {
    const { items, pagination } = await this.portal.list(await this.store(slug), principal, query);
    return withMeta(items, { pagination });
  }

  @Get('bookings/:id')
  @ApiOperation({ summary: 'One of your bookings: items, money, rental, agreements, requests.' })
  async booking(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) bookingId: string,
  ): Promise<PortalBookingDetail> {
    return this.portal.get(await this.store(slug), principal, bookingId);
  }

  @Post('quote')
  @HttpCode(200)
  @RateLimit({ name: 'portal-quote', by: 'user', limit: 120, windowSeconds: MINUTE })
  @ApiOperation({ summary: 'Price a rental for you, with any pricing that applies to you.' })
  async quote(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(storeQuoteSchema)) input: StoreQuoteInput,
  ): Promise<StoreQuote> {
    return this.portal.quote(await this.store(slug), principal, input);
  }

  @Post('bookings')
  @RateLimit({ name: 'portal-book', by: 'user', limit: 20, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Book online. The booking holds its units and waits for the business to confirm.',
  })
  async book(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(onlineBookingSchema)) input: OnlineBookingInput,
  ): Promise<PortalBookingDetail> {
    return this.portal.book(await this.store(slug), principal, input);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a booking the business has not confirmed yet.' })
  async cancel(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) bookingId: string,
    @Body(new ZodValidationPipe(portalCancelSchema)) input: PortalCancelInput,
  ): Promise<PortalBookingDetail> {
    return this.portal.cancel(await this.store(slug), principal, bookingId, input);
  }

  @Post('bookings/:id/pay')
  @HttpCode(200)
  @RateLimit({ name: 'portal-pay', by: 'user', limit: 30, windowSeconds: HOUR })
  @ApiOperation({
    summary:
      'Start an online payment for what the booking owes. Needs an Idempotency-Key header. The payment counts when the gateway confirms it.',
  })
  async pay(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) bookingId: string,
    @IdempotencyKey() key: string,
  ): Promise<PortalCheckout> {
    return this.portal.payOnline(await this.store(slug), principal, bookingId, key);
  }

  @Get('requests')
  @ApiOperation({ summary: 'What you have asked the business for.' })
  async requests(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
  ): Promise<PortalRequest[]> {
    return this.portal.requests(await this.store(slug), principal);
  }

  @Post('requests')
  @RateLimit({ name: 'portal-request', by: 'user', limit: 30, windowSeconds: HOUR })
  @ApiOperation({
    summary: 'Ask to cancel, move or extend a booking, or ask a question. Staff answer it.',
  })
  async createRequest(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Body(new ZodValidationPipe(portalRequestSchema)) input: PortalRequestInput,
  ): Promise<PortalRequest> {
    return this.portal.createRequest(await this.store(slug), principal, input);
  }

  @Post('requests/:id/withdraw')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take back a request that has not been answered.' })
  async withdrawRequest(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) requestId: string,
  ): Promise<PortalRequest> {
    return this.portal.withdrawRequest(await this.store(slug), principal, requestId);
  }

  @Post('documents/:id/download')
  @HttpCode(200)
  @RateLimit({ name: 'portal-download', by: 'user', limit: 60, windowSeconds: 10 * MINUTE })
  @ApiOperation({ summary: 'A short-lived link to one of your agreements or receipts.' })
  async download(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) documentId: string,
  ): Promise<DownloadLink> {
    return this.portal.download(await this.store(slug), principal, documentId);
  }

  @Post('payments/:id/receipt')
  @HttpCode(200)
  @RateLimit({ name: 'portal-receipt', by: 'user', limit: 30, windowSeconds: 10 * MINUTE })
  @ApiOperation({ summary: 'The receipt for one of your payments.' })
  async receipt(
    @CurrentPrincipal() principal: Principal,
    @Param('slug', slugPipe()) slug: string,
    @Param('id', id()) paymentId: string,
  ): Promise<DownloadLink> {
    return this.portal.receipt(await this.store(slug), principal, paymentId);
  }
}
