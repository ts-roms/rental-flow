import { Injectable } from '@nestjs/common';
import type { Prisma } from '@rentflow/database';
import {
  AuthErrorCodes,
  ErrorCodes,
  StorefrontErrorCodes,
  type PortalAddress,
  type PortalProfile,
  type PortalSession,
} from '@rentflow/types';
import type {
  CustomerJoinInput,
  CustomerRegisterInput,
  PortalAddressInput,
  PortalProfileInput,
  CustomerNotificationChoiceInput,
} from '@rentflow/validation';
import { PlatformPrismaService } from '../../../common/database/platform-prisma.service.js';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { PasswordService } from '../../../common/security/password.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { AccountService } from '../../auth/application/account.service.js';
import { SessionService, type IssuedSession } from '../../auth/application/session.service.js';
import { isUniqueViolation } from '../../auth/infrastructure/identity.repository.js';
import { conflict, notFound } from '../../catalog/application/catalog.support.js';
import { StoreAccess, type Store } from './store-access.service.js';

const MAX_ADDRESSES = 10;

const profileInclude = {
  addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
} satisfies Prisma.CustomerInclude;
type ProfileRow = Prisma.CustomerGetPayload<{ include: typeof profileInclude }>;

const toAddress = (row: ProfileRow['addresses'][number]): PortalAddress => ({
  id: row.id,
  label: row.label,
  addressLine: row.addressLine,
  city: row.city,
  province: row.province,
  postalCode: row.postalCode,
  country: row.country,
  isDefault: row.isDefault,
});

const toProfile = (row: ProfileRow, fallbackEmail: string): PortalProfile => ({
  id: row.id,
  firstName: row.firstName,
  lastName: row.lastName,
  companyName: row.companyName,
  email: row.email ?? fallbackEmail,
  phone: row.phone,
  blocked: row.status === 'BLOCKED',
  notifyEmail: row.notifyEmail,
  notifySms: row.notifySms,
  addresses: row.addresses.map(toAddress),
});

const emailNotVerified = () =>
  new AppException(
    403,
    StorefrontErrorCodes.EMAIL_NOT_VERIFIED,
    'Confirm your email address first. We sent you a link when you signed up.',
  );

/** Where the web application sends a customer back to after a link in an email. */
export const accountPath = (slug: string): string => `/${slug}/account`;

/**
 * Customer accounts.
 *
 * A person has one sign-in for the whole service and a separate customer
 * record with each business they rent from. A business sees only its own
 * record of them.
 *
 * The rule that matters most here: a business may already hold a record
 * under an email address, with bookings and documents attached, before that
 * person ever signs up. Such a record is handed to an account only once the
 * account has proved it owns the address. Otherwise anyone could read a
 * stranger's history by signing up with their email.
 */
@Injectable()
export class CustomerAccountsService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly tenantDb: TenantDb,
    private readonly access: StoreAccess,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly account: AccountService,
    private readonly audit: AuditService,
  ) {}

  /** Creates a sign-in and, where it is safe to, the customer record. Signs the person in. */
  async register(store: Store, input: CustomerRegisterInput): Promise<IssuedSession> {
    const taken = () =>
      new AppException(
        409,
        AuthErrorCodes.EMAIL_TAKEN,
        'There is already an account with this email address. Sign in instead.',
      );
    const db = this.platform.client;
    if (await db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw taken();
    }
    const passwordHash = await this.passwords.hash(input.password);
    let user: { id: string; email: string; firstName: string };
    try {
      user = await db.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: input.email,
            passwordHash,
            firstName: input.firstName,
            lastName: input.lastName,
          },
          select: { id: true, email: true, firstName: true },
        });
        const existing = await tx.customer.findFirst({
          where: { tenantId: store.id, email: input.email },
          select: { id: true },
        });
        // A record the business already holds waits for the email to be confirmed.
        if (!existing) {
          await tx.customer.create({
            data: {
              tenantId: store.id,
              userId: created.id,
              firstName: input.firstName,
              lastName: input.lastName,
              email: input.email,
              phone: input.phone,
            },
          });
        }
        await this.audit.record(tx, {
          tenantId: store.id,
          actorUserId: created.id,
          action: 'customer.registered',
          entityType: 'user',
          entityId: created.id,
          metadata: { claimPending: existing !== null },
        });
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'email')) throw taken();
      throw error;
    }
    await this.account.sendVerificationEmail(user, accountPath(store.slug));
    return this.sessions.start(user.id, null);
  }

  /** Who is signed in, as this business knows them. */
  async session(store: Store, principal: Principal): Promise<PortalSession> {
    const user = await this.platform.client.user.findUnique({
      where: { id: principal.userId },
      select: { email: true, firstName: true, lastName: true, emailVerifiedAt: true },
    });
    if (!user) throw new AppException(401, ErrorCodes.UNAUTHENTICATED, 'Sign in to continue.');
    const verified = user.emailVerifiedAt !== null;
    const { customer, held } = await this.tenantDb.runAs(store.id, async (tx, tenantId) => {
      const customer = await tx.customer.findFirst({
        where: { tenantId, userId: principal.userId, status: { not: 'ARCHIVED' } },
        include: profileInclude,
      });
      const held = customer
        ? null
        : await tx.customer.findFirst({
            where: { tenantId, email: user.email, userId: null },
            select: { id: true },
          });
      return { customer, held };
    });
    let cannotBookReason: string | null = null;
    if (!store.canBook) cannotBookReason = 'This business is not taking bookings online.';
    else if (!customer) cannotBookReason = 'Add your details to book with this business.';
    else if (customer.status === 'BLOCKED') {
      cannotBookReason = 'This business is not taking bookings from this account. Contact them.';
    } else if (!verified) cannotBookReason = 'Confirm your email address to book.';
    return {
      store: { slug: store.slug, name: store.name },
      user: {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        emailVerified: verified,
      },
      customer: customer ? toProfile(customer, user.email) : null,
      join: customer ? null : held && !verified ? 'VERIFY_EMAIL' : 'NEW',
      cannotBookReason,
    };
  }

  /**
   * Gives a signed-in person a customer record with this business: the one
   * the business already holds under their confirmed email, or a new one.
   */
  async join(store: Store, principal: Principal, input: CustomerJoinInput): Promise<PortalSession> {
    const user = await this.platform.client.user.findUnique({
      where: { id: principal.userId },
      select: { email: true, firstName: true, lastName: true, emailVerifiedAt: true },
    });
    if (!user) throw new AppException(401, ErrorCodes.UNAUTHENTICATED, 'Sign in to continue.');
    try {
      await this.access.run(store, principal.userId, () =>
        this.tenantDb.run(async (tx, tenantId) => {
          const mine = await tx.customer.findFirst({
            where: { tenantId, userId: principal.userId },
            select: { id: true },
          });
          if (mine) return;
          const held = await tx.customer.findFirst({
            where: { tenantId, email: user.email },
            select: { id: true, userId: true, phone: true },
          });
          if (held?.userId) {
            throw conflict(
              'This email address is already in use by another account here. Contact the business.',
            );
          }
          if (held) {
            if (!user.emailVerifiedAt) throw emailNotVerified();
            await tx.customer.updateMany({
              where: { tenantId, id: held.id, userId: null },
              data: { userId: principal.userId, ...(held.phone ? {} : { phone: input.phone }) },
            });
            await this.audit.record(tx, {
              action: 'customer.account_linked',
              entityType: 'customer',
              entityId: held.id,
            });
            return;
          }
          const created = await tx.customer.create({
            data: {
              tenantId,
              userId: principal.userId,
              firstName: user.firstName,
              lastName: user.lastName,
              email: user.email,
              phone: input.phone,
            },
            select: { id: true },
          });
          await this.audit.record(tx, {
            action: 'customer.joined',
            entityType: 'customer',
            entityId: created.id,
          });
        }),
      );
    } catch (error) {
      // Two requests at once: the other one made the record.
      if (!isUniqueViolation(error)) throw error;
    }
    return this.session(store, principal);
  }

  /** Sends the confirmation email again, with a link back to this business. */
  resendVerification(store: Store, principal: Principal): Promise<void> {
    return this.account.resendVerification(principal, accountPath(store.slug));
  }

  // --- The customer's own details --------------------------------------------------------

  updateProfile(
    store: Store,
    principal: Principal,
    input: PortalProfileInput,
  ): Promise<PortalProfile> {
    return this.own(store, principal, async (tx, tenantId, customerId) => {
      await tx.customer.updateMany({
        where: { tenantId, id: customerId },
        data: {
          firstName: input.firstName,
          lastName: input.lastName,
          companyName: input.companyName,
          phone: input.phone,
        },
      });
      await this.audit.record(tx, {
        action: 'customer.updated_own_details',
        entityType: 'customer',
        entityId: customerId,
      });
      return this.profile(tx, tenantId, customerId, principal.email);
    });
  }

  /** The customer's own choice about reminders. Messages a booking needs are always sent. */
  setNotificationChoice(
    store: Store,
    principal: Principal,
    input: CustomerNotificationChoiceInput,
  ): Promise<PortalProfile> {
    return this.own(store, principal, async (tx, tenantId, customerId) => {
      await tx.customer.updateMany({
        where: { tenantId, id: customerId },
        data: {
          ...(input.notifyEmail === undefined ? {} : { notifyEmail: input.notifyEmail }),
          ...(input.notifySms === undefined ? {} : { notifySms: input.notifySms }),
        },
      });
      await this.audit.record(tx, {
        action: 'customer.changed_own_notifications',
        entityType: 'customer',
        entityId: customerId,
        metadata: { ...input },
      });
      return this.profile(tx, tenantId, customerId, principal.email);
    });
  }

  addAddress(
    store: Store,
    principal: Principal,
    input: PortalAddressInput,
  ): Promise<PortalProfile> {
    return this.own(store, principal, async (tx, tenantId, customerId) => {
      const count = await tx.customerAddress.count({ where: { tenantId, customerId } });
      if (count >= MAX_ADDRESSES) {
        throw conflict(`You can keep at most ${MAX_ADDRESSES} addresses. Remove one first.`);
      }
      const isDefault = input.isDefault || count === 0;
      if (isDefault) await this.clearDefault(tx, tenantId, customerId);
      await tx.customerAddress.create({ data: { tenantId, customerId, ...input, isDefault } });
      return this.profile(tx, tenantId, customerId, principal.email);
    });
  }

  updateAddress(
    store: Store,
    principal: Principal,
    id: string,
    input: PortalAddressInput,
  ): Promise<PortalProfile> {
    return this.own(store, principal, async (tx, tenantId, customerId) => {
      const address = await tx.customerAddress.findFirst({
        where: { tenantId, customerId, id },
        select: { id: true, isDefault: true },
      });
      if (!address) throw notFound('address');
      if (input.isDefault && !address.isDefault) await this.clearDefault(tx, tenantId, customerId);
      await tx.customerAddress.updateMany({
        where: { tenantId, customerId, id },
        // The default address stays the default until another one is chosen.
        data: { ...input, isDefault: input.isDefault || address.isDefault },
      });
      return this.profile(tx, tenantId, customerId, principal.email);
    });
  }

  removeAddress(store: Store, principal: Principal, id: string): Promise<PortalProfile> {
    return this.own(store, principal, async (tx, tenantId, customerId) => {
      const removed = await tx.customerAddress.deleteMany({ where: { tenantId, customerId, id } });
      if (removed.count === 0) throw notFound('address');
      return this.profile(tx, tenantId, customerId, principal.email);
    });
  }

  // --- Internals ---------------------------------------------------------------------

  /** Runs `work` on the signed-in person's own customer record, and nobody else's. */
  private async own<T>(
    store: Store,
    principal: Principal,
    work: (tx: TenantTx, tenantId: string, customerId: string) => Promise<T>,
  ): Promise<T> {
    const customer = await this.access.requireCustomer(store, principal.userId);
    return this.access.run(store, principal.userId, () =>
      this.tenantDb.run((tx, tenantId) => work(tx, tenantId, customer.id)),
    );
  }

  private clearDefault(tx: TenantTx, tenantId: string, customerId: string) {
    return tx.customerAddress.updateMany({
      where: { tenantId, customerId, isDefault: true },
      data: { isDefault: false },
    });
  }

  private async profile(
    tx: TenantTx,
    tenantId: string,
    customerId: string,
    email: string,
  ): Promise<PortalProfile> {
    const row = await tx.customer.findFirstOrThrow({
      where: { tenantId, id: customerId },
      include: profileInclude,
    });
    return toProfile(row, email);
  }
}
