import { randomUUID } from 'node:crypto';
import {
  dispatchNotifications,
  queueReminders,
  raiseBillingNotifications,
  type NotificationSenders,
} from '@rentflow/database';
import type {
  BranchInfo,
  BusinessProfile,
  CategoryDetail,
  InboxNotification,
  InboxSummary,
  MyNotificationPreference,
  NotificationDelivery,
  NotificationDeliveryDetail,
  NotificationPreview,
  NotificationSettings,
  PortalBookingDetail,
  PortalProfile,
  ProductDetail,
  RentalDetail,
  SendMailJob,
  WorkOrderDetail,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  Browser,
  PASSWORD,
  bootTestApp,
  inviteAndAccept,
  uniqueEmail,
  type TestApp,
} from './harness.js';

let sequence = 0;
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;
const at = (date: string, time = '09:00') => `${date}T${time}:00+08:00`;

interface Reply<T> {
  status: number;
  body: { data: T; error?: { code: string; message: string; details?: { path: string }[] } };
}

describe('Notifications', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  async function ok<T>(response: Promise<Reply<T>> | PromiseLike<Reply<T>>, status = 200) {
    const settled = await response;
    expect(settled.status, JSON.stringify(settled.body)).toBe(status);
    return settled.body.data;
  }
  const created = <T>(browser: Browser, path: string, body: object) =>
    ok<T>(browser.post(path, body), 201);
  const paths = (response: Reply<unknown>) =>
    (response.body.error?.details ?? []).map((detail) => detail.path);
  const keyed = (browser: Browser, path: string, body: object) =>
    browser.post(path, body, { 'Idempotency-Key': randomUUID() }) as Promise<Reply<{ id: string }>>;

  /** A business with its site on, one car product with two cars, and a 500.00 deposit. */
  async function shop(name: string) {
    const owner = new Browser(t);
    const { email: ownerEmail } = await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    const slug = owner.context!.tenant!.slug;
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const profile: BusinessProfile = (await owner.get('/business').expect(200)).body.data;
    // The public site, which these tests book through, is an Enterprise feature.
    const enterprise = await t.platform.subscriptionPlan.findFirstOrThrow({
      where: { key: 'ENTERPRISE' },
    });
    await t.platform.subscription.update({
      where: { tenantId: owner.context!.tenant!.id },
      data: { planId: enterprise.id },
    });
    await owner
      .put('/business', { ...profile, taxRate: '0', taxInclusive: false, handoverPayment: 'NONE' })
      .expect(200);
    await owner
      .put('/rental-rules', { values: { depositType: 'FIXED', depositValue: '500' } })
      .expect(200);
    const category = await created<CategoryDetail>(owner, '/categories', {
      name: unique('Cars'),
      inventoryModel: 'SERIALIZED',
    });
    const car = await created<ProductDetail>(owner, '/products', {
      categoryId: category.id,
      name: unique('Sedan'),
      description: 'A compact sedan.',
      inventoryModel: 'SERIALIZED',
    });
    await owner.patch(`/products/${car.id}/status`, { status: 'ACTIVE' }).expect(200);
    await owner
      .put(`/products/${car.id}/rates`, { rates: [{ unit: 'DAY', amount: '1000' }] })
      .expect(200);
    const assets: { id: string }[] = [];
    for (let i = 0; i < 2; i += 1) {
      assets.push(
        await created(owner, '/assets', {
          productId: car.id,
          branchId: main.id,
          assetTag: unique('TAG').toUpperCase(),
        }),
      );
    }
    await owner
      .put('/storefront/settings', {
        enabled: true,
        tagline: 'Cars for every trip',
        about: 'A family business.',
        onlineBookingEnabled: true,
        onlineHoldMinutes: 1440,
        paymentInstructions: 'Pay at the counter.',
      })
      .expect(200);
    const wants = (from = '2027-03-01', to = '2027-03-03') => ({
      branchId: main.id,
      startsAt: at(from),
      endsAt: at(to),
      items: [{ productId: car.id }],
      acceptPolicies: true,
    });
    return { owner, ownerEmail, tenantId, slug, main, car, assets, wants };
  }

  /** Someone who signs up on a business's site and confirms their email. */
  async function shopper(slug: string) {
    const browser = new Browser(t);
    const email = uniqueEmail('shopper');
    const response = await browser.post(`/store/${slug}/register`, {
      firstName: 'Maria',
      lastName: 'Santos',
      email,
      phone: '09175550101',
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const token = t.mail.tokenFor(email, '/verify-email')!;
    expect((await new Browser(t).post('/auth/verify-email', { token })).status).toBe(204);
    return { browser, email };
  }

  /** What was written for a business, as "event channel audience status", sorted. */
  async function written(tenantId: string, event?: string) {
    const rows = await t.platform.notification.findMany({
      where: { tenantId, ...(event ? { event } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows;
  }
  const brief = (rows: { event: string; channel: string; audience: string }[]) =>
    rows.map((row) => `${row.event} ${row.channel} ${row.audience}`).sort();

  /** Senders that record what they were given. */
  function recorder(options: { fail?: boolean; sms?: boolean } = {}) {
    const emails: SendMailJob[] = [];
    const texts: { to: string; text: string }[] = [];
    const senders: NotificationSenders = {
      email: async (message) => {
        if (options.fail) throw new Error('Connection refused by the mail server');
        emails.push(message);
        return 'queued as TEST';
      },
      sms: options.sms
        ? async (message) => {
            texts.push(message);
            return 'accepted';
          }
        : null,
    };
    return { senders, emails, texts };
  }

  // -------------------------------------------------------------------------
  describe('what a booking tells people as it moves along', () => {
    it('writes a message for each step, to the customer and to the staff who should know', async () => {
      const { owner, ownerEmail, tenantId, slug, wants } = await shop('Notify Rentals');
      const cashier = await inviteAndAccept(t, owner, 'CASHIER');
      const { browser, email } = await shopper(slug);

      // Booked online: the customer hears it arrived, and staff hear there is something to check.
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants()) as Promise<Reply<PortalBookingDetail>>,
        201,
      );
      expect(booking.status).toBe('PENDING');
      let rows = await written(tenantId);
      // Staff are told inside the application unless the business also switches email on.
      expect(brief(rows)).toEqual([
        'booking.new IN_APP STAFF',
        'booking.new IN_APP STAFF',
        'booking.received EMAIL CUSTOMER',
        'booking.received IN_APP CUSTOMER',
      ]);
      const toCustomer = rows.find(
        (row) => row.event === 'booking.received' && row.channel === 'EMAIL',
      )!;
      expect(toCustomer).toMatchObject({
        recipient: email,
        status: 'PENDING',
        link: `/${slug}/account/bookings/${booking.id}`,
        entityType: 'booking',
        entityId: booking.id,
      });
      expect(toCustomer.subject).toContain(booking.reference);
      expect(toCustomer.body).toContain('Maria');
      expect(toCustomer.body).not.toContain('{{');
      const inApp = rows.find(
        (row) => row.event === 'booking.new' && row.userId === owner.context!.user.id,
      )!;
      expect(inApp).toMatchObject({
        userId: owner.context!.user.id,
        status: 'SENT',
        link: `/app/bookings/${booking.id}`,
      });
      // A colleague who can see bookings is told too, each in their own inbox.
      const cashierUser = await t.platform.user.findUniqueOrThrow({
        where: { email: cashier.email },
      });
      expect(rows.some((row) => row.event === 'booking.new' && row.userId === cashierUser.id)).toBe(
        true,
      );
      void ownerEmail;

      await ok(owner.post(`/bookings/${booking.id}/confirm`, {}), 200);
      await ok(
        keyed(owner, '/payments', { bookingId: booking.id, method: 'CASH', amount: '2500' }),
        201,
      );
      const rental = await created<RentalDetail>(owner, '/rentals', {
        bookingId: booking.id,
        withoutContract: true,
      });
      await ok(
        owner.post(`/rentals/${rental.id}/check-in`, {
          items: rental.items.map((item) => ({
            rentalItemId: item.id,
            condition: 'GOOD',
            checklist: [],
            damages: [],
          })),
        }),
        200,
      );
      await ok(
        keyed(owner, '/refunds', {
          bookingId: booking.id,
          targetType: 'DEPOSIT',
          amount: '500',
          method: 'CASH',
          reason: 'Returned in order',
        }),
        201,
      );
      rows = await written(tenantId);
      const customerEvents = [
        ...new Set(rows.filter((row) => row.audience === 'CUSTOMER').map((row) => row.event)),
      ].sort();
      expect(customerEvents).toEqual([
        'booking.confirmed',
        'booking.received',
        'deposit.refunded',
        'payment.received',
        'rental.returned',
      ]);
      const paid = rows.find((row) => row.event === 'payment.received' && row.channel === 'EMAIL')!;
      expect(paid.body).toContain('PHP 2,500.00');
      const refunded = rows.find(
        (row) => row.event === 'deposit.refunded' && row.channel === 'EMAIL',
      )!;
      expect(refunded.body).toContain('PHP 500.00');
      // Each was written once per channel, however the steps were reached.
      expect(new Set(rows.map((row) => row.dedupeKey)).size).toBe(rows.length);

      // A second booking, cancelled by the customer: staff hear of it.
      const second = await ok(
        browser.post(`/portal/${slug}/bookings`, wants('2027-05-01', '2027-05-02')) as Promise<
          Reply<PortalBookingDetail>
        >,
        201,
      );
      await ok(
        browser.post(`/portal/${slug}/bookings/${second.id}/cancel`, { reason: 'Plans changed' }),
        200,
      );
      const cancelled = (await written(tenantId)).filter((row) => row.entityId === second.id);
      expect(brief(cancelled)).toContain('booking.cancelled_by_customer IN_APP STAFF');
      expect(brief(cancelled)).toContain('booking.cancelled EMAIL CUSTOMER');
    });

    it('tells staff when a customer asks for something, and the customer when it is answered', async () => {
      const { owner, tenantId, slug, wants } = await shop('Asking Rentals');
      const { browser } = await shopper(slug);
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants()) as Promise<Reply<PortalBookingDetail>>,
        201,
      );
      await ok(owner.post(`/bookings/${booking.id}/confirm`, {}), 200);
      const asked = await ok(
        browser.post(`/portal/${slug}/requests`, {
          type: 'RESCHEDULE',
          bookingId: booking.id,
          message: 'Could we start a day later?',
          requestedStartsAt: at('2027-03-02'),
          requestedEndsAt: at('2027-03-04'),
        }) as Promise<Reply<{ id: string }>>,
        201,
      );
      expect(brief(await written(tenantId, 'request.new'))).toEqual(['request.new IN_APP STAFF']);
      await ok(
        owner.post(`/customer-requests/${asked.id}/answer`, {
          outcome: 'DECLINED',
          response: 'Sorry, fully booked.',
        }),
        200,
      );
      const answer = await written(tenantId, 'request.answered');
      expect(brief(answer)).toEqual([
        'request.answered EMAIL CUSTOMER',
        'request.answered IN_APP CUSTOMER',
      ]);
      expect(answer.find((row) => row.channel === 'EMAIL')!.body).toContain('Sorry, fully booked.');
    });

    it('tells the person a work order is given to, and nobody else', async () => {
      const { owner, tenantId, assets } = await shop('Assign Rentals');
      const manager = await inviteAndAccept(t, owner, 'INVENTORY_MANAGER');
      const user = await t.platform.user.findUniqueOrThrow({ where: { email: manager.email } });
      const order = await created<WorkOrderDetail>(owner, '/maintenance/work-orders', {
        assetId: assets[0]!.id,
        title: 'Replace wipers',
        assignedToId: user.id,
        plannedStart: at('2027-04-05'),
        plannedEnd: at('2027-04-06'),
      });
      const rows = await written(tenantId, 'maintenance.assigned');
      expect(brief(rows)).toEqual([
        'maintenance.assigned EMAIL STAFF',
        'maintenance.assigned IN_APP STAFF',
      ]);
      expect(rows.every((row) => row.userId === user.id)).toBe(true);
      expect(rows[0]).toMatchObject({ link: `/app/maintenance/work-orders/${order.id}` });
      expect(rows.find((row) => row.channel === 'EMAIL')!.subject).toContain('WO-000001');
      // Giving it to the same person again says nothing new; giving it to oneself says nothing at all.
      await owner
        .patch(`/maintenance/work-orders/${order.id}`, { assignedToId: owner.context!.user.id })
        .expect(200);
      expect(await written(tenantId, 'maintenance.assigned')).toHaveLength(2);
    });
  });

  // -------------------------------------------------------------------------
  describe('delivery', () => {
    it('sends what is waiting, tries again after a failure, and gives up in the end', async () => {
      const { owner, tenantId, slug, wants } = await shop('Delivery Rentals');
      const { browser, email } = await shopper(slug);
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants()) as Promise<Reply<PortalBookingDetail>>,
        201,
      );
      // Leave one email waiting: the customer's.
      await t.platform.notification.updateMany({
        where: { tenantId, event: 'booking.new', channel: 'EMAIL' },
        data: { status: 'SKIPPED' },
      });

      const down = recorder({ fail: true });
      const start = new Date();
      let result = await dispatchNotifications(t.platform, down.senders, { tenantId, now: start });
      expect(result).toEqual({ sent: 0, retrying: 1, failed: 0, skipped: 0 });
      let row = (await written(tenantId, 'booking.received')).find((r) => r.channel === 'EMAIL')!;
      expect(row).toMatchObject({ status: 'PENDING', attempts: 1 });
      expect(row.lastError).toContain('Connection refused');
      expect(row.nextAttemptAt.getTime()).toBe(start.getTime() + 60_000);
      // Not due yet: nothing is tried.
      result = await dispatchNotifications(t.platform, down.senders, { tenantId, now: start });
      expect(result).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });

      // Four more failures, each after its wait, and it is given up.
      let clock = start.getTime();
      for (const wait of [60, 300, 900, 3600]) {
        clock += wait * 1000;
        result = await dispatchNotifications(t.platform, down.senders, {
          tenantId,
          now: new Date(clock),
        });
      }
      expect(result).toEqual({ sent: 0, retrying: 0, failed: 1, skipped: 0 });
      row = (await written(tenantId, 'booking.received')).find((r) => r.channel === 'EMAIL')!;
      expect(row).toMatchObject({ status: 'FAILED', attempts: 5 });
      const attempts = await t.platform.notificationLog.findMany({
        where: { notificationId: row.id },
        orderBy: { attempt: 'asc' },
      });
      expect(attempts.map((log) => [log.attempt, log.ok])).toEqual([
        [1, false],
        [2, false],
        [3, false],
        [4, false],
        [5, false],
      ]);
      // The log of attempts cannot be rewritten, even by the application itself.
      await expect(
        t.appDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
          await tx.$executeRaw`UPDATE notification_logs SET detail = 'tidied' WHERE notification_id = ${row.id}::uuid`;
        }),
      ).rejects.toThrow(/permission denied/);

      // Staff see it in the log and send it again.
      const listed = await ok<NotificationDelivery[]>(
        owner.get('/notifications/deliveries?status=FAILED'),
      );
      expect(listed).toMatchObject([
        {
          id: row.id,
          event: 'booking.received',
          channel: 'EMAIL',
          audience: 'CUSTOMER',
          recipient: email,
          recipientName: 'Maria Santos',
          status: 'FAILED',
          attempts: 5,
        },
      ]);
      const detail = await ok<NotificationDeliveryDetail>(
        owner.get(`/notifications/deliveries/${row.id}`),
      );
      expect(detail.attemptLog).toHaveLength(5);
      expect(detail.body).toContain(booking.reference);
      const again = await ok<NotificationDeliveryDetail>(
        owner.post(`/notifications/deliveries/${row.id}/retry`, {}),
      );
      expect(again).toMatchObject({ status: 'PENDING', attempts: 0 });
      // An in-app message has nothing to send again.
      const inApp = (await written(tenantId)).find((r) => r.channel === 'IN_APP')!;
      expect((await owner.post(`/notifications/deliveries/${inApp.id}/retry`, {})).status).toBe(
        409,
      );

      const up = recorder();
      result = await dispatchNotifications(t.platform, up.senders, {
        tenantId,
        appUrl: 'https://app.example.test/',
      });
      expect(result).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
      expect(up.emails).toHaveLength(1);
      expect(up.emails[0]).toMatchObject({ to: email });
      expect(up.emails[0]!.subject).toContain(booking.reference);
      expect(up.emails[0]!.text).toContain(
        `https://app.example.test/${slug}/account/bookings/${booking.id}`,
      );
      expect(up.emails[0]!.text).toContain('Delivery Rentals');
      expect(up.emails[0]!.html).not.toContain('<script');
      row = (await written(tenantId, 'booking.received')).find((r) => r.channel === 'EMAIL')!;
      expect(row.status).toBe('SENT');
      expect(row.sentAt).toBeTruthy();
      // Sent once: another run finds nothing.
      expect((await dispatchNotifications(t.platform, up.senders, { tenantId })).sent).toBe(0);
    });

    it('records a text message as skipped while no provider is set up, and sends it when one is', async () => {
      const { owner, tenantId, slug, wants } = await shop('Texting Rentals');
      const settings = await ok<NotificationSettings>(owner.get('/notifications/settings'));
      expect(settings.smsAvailable).toBe(false);
      await owner
        .put('/notifications/settings/switches', {
          switches: [{ event: 'booking.received', channel: 'SMS', enabled: true }],
        })
        .expect(200);
      const { browser } = await shopper(slug);
      await ok(browser.post(`/portal/${slug}/bookings`, wants()), 201);
      await ok(browser.post(`/portal/${slug}/bookings`, wants('2027-05-01', '2027-05-02')), 201);
      const texts = (await written(tenantId, 'booking.received')).filter(
        (row) => row.channel === 'SMS',
      );
      expect(texts).toHaveLength(2);
      expect(texts[0]).toMatchObject({ recipient: '09175550101', status: 'PENDING' });
      await t.platform.notification.updateMany({
        where: { tenantId, channel: 'EMAIL' },
        data: { status: 'SKIPPED' },
      });
      await t.platform.notification.update({
        where: { id: texts[1]!.id },
        data: { nextAttemptAt: new Date(Date.now() + 3_600_000) },
      });

      const none = recorder();
      expect(await dispatchNotifications(t.platform, none.senders, { tenantId })).toEqual({
        sent: 0,
        retrying: 0,
        failed: 0,
        skipped: 1,
      });
      const skipped = await t.platform.notification.findUniqueOrThrow({
        where: { id: texts[0]!.id },
      });
      expect(skipped.status).toBe('SKIPPED');
      expect(skipped.lastError).toMatch(/text-message provider/i);

      const provider = recorder({ sms: true });
      await dispatchNotifications(t.platform, provider.senders, {
        tenantId,
        now: new Date(Date.now() + 2 * 3_600_000),
      });
      expect(provider.texts).toHaveLength(1);
      expect(provider.texts[0]!.to).toBe('09175550101');
      expect(provider.texts[0]!.text.length).toBeLessThanOrEqual(480);
    });
  });

  // -------------------------------------------------------------------------
  describe('what a business chooses', () => {
    it('switches a notification off, writes its own wording, and goes back to the built-in one', async () => {
      const { owner, tenantId, slug, wants } = await shop('Choosy Rentals');
      const staff = (await inviteAndAccept(t, owner, 'STAFF')).browser;
      const manager = (await inviteAndAccept(t, owner, 'BRANCH_MANAGER')).browser;

      const settings = await ok<NotificationSettings>(owner.get('/notifications/settings'));
      expect(settings.reminderHoursBefore).toBe(24);
      expect(settings.events).toHaveLength(19);
      const received = settings.events.find((event) => event.key === 'booking.received')!;
      expect(received).toMatchObject({ audience: 'CUSTOMER', optional: false });
      expect(received.channels.map((c) => [c.channel, c.enabled, c.customised])).toEqual([
        ['EMAIL', true, false],
        ['SMS', false, false],
        ['IN_APP', true, false],
      ]);
      // Who may look and who may change.
      expect((await staff.get('/notifications/settings')).status).toBe(403);
      expect((await manager.get('/notifications/settings')).status).toBe(200);
      const off = { switches: [{ event: 'booking.received', channel: 'EMAIL', enabled: false }] };
      expect((await manager.put('/notifications/settings/switches', off)).status).toBe(403);
      // A switch for a channel the notification does not use is refused.
      expect(
        (
          await owner.put('/notifications/settings/switches', {
            switches: [{ event: 'maintenance.assigned', channel: 'SMS', enabled: true }],
          })
        ).status,
      ).toBe(422);

      const after = await ok<NotificationSettings>(
        owner.put('/notifications/settings/switches', off),
      );
      expect(
        after.events
          .find((event) => event.key === 'booking.received')!
          .channels.find((c) => c.channel === 'EMAIL')!.enabled,
      ).toBe(false);

      // Own wording, with only the names this notification has.
      const wording = {
        event: 'booking.received',
        channel: 'IN_APP',
        subject: 'Salamat, {{customerName}}!',
        body: 'Natanggap namin ang booking {{reference}}.\n\nAbangan ang kumpirmasyon.',
      };
      const bad = await owner.put('/notifications/templates', {
        ...wording,
        body: 'Pay {{amount}} now. {{reference}}',
      });
      expect([bad.status, paths(bad as Reply<unknown>)]).toEqual([422, ['body']]);
      expect(bad.body.error.details[0].message).toContain('{{amount}}');
      const preview = await ok<NotificationPreview>(
        owner.post('/notifications/templates/preview', wording),
      );
      expect(preview.subject).toMatch(/^Salamat, .+!$/);
      expect(preview.body).not.toContain('{{');
      expect(await t.platform.notificationTemplate.count({ where: { tenantId } })).toBe(0);
      const saved = await ok<NotificationSettings>(owner.put('/notifications/templates', wording));
      expect(
        saved.events
          .find((event) => event.key === 'booking.received')!
          .channels.find((c) => c.channel === 'IN_APP'),
      ).toMatchObject({ customised: true, subject: wording.subject, body: wording.body });

      const { browser } = await shopper(slug);
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants()) as Promise<Reply<PortalBookingDetail>>,
        201,
      );
      let rows = await written(tenantId, 'booking.received');
      expect(brief(rows)).toEqual(['booking.received IN_APP CUSTOMER']);
      expect(rows[0]).toMatchObject({
        subject: 'Salamat, Maria Santos!',
        body: `Natanggap namin ang booking ${booking.reference}.\n\nAbangan ang kumpirmasyon.`,
      });

      // Back to the built-in wording and the default switches.
      const reset = await ok<NotificationSettings>(
        owner.delete('/notifications/templates?event=booking.received&channel=IN_APP'),
      );
      expect(
        reset.events
          .find((event) => event.key === 'booking.received')!
          .channels.find((c) => c.channel === 'IN_APP')!.customised,
      ).toBe(false);
      await owner
        .put('/notifications/settings/switches', {
          switches: [{ event: 'booking.received', channel: 'EMAIL', enabled: true }],
        })
        .expect(200);
      await ok(browser.post(`/portal/${slug}/bookings`, wants('2027-05-01', '2027-05-02')), 201);
      rows = (await written(tenantId, 'booking.received')).slice(1);
      expect(brief(rows)).toEqual([
        'booking.received EMAIL CUSTOMER',
        'booking.received IN_APP CUSTOMER',
      ]);
      expect(rows[0]!.subject).not.toContain('Salamat');

      // The reminder time is a whole number of hours, up to a week.
      expect(
        (await owner.put('/notifications/settings/reminder', { reminderHoursBefore: 0 })).status,
      ).toBe(422);
      expect(
        (await owner.put('/notifications/settings/reminder', { reminderHoursBefore: 169 })).status,
      ).toBe(422);
      expect(
        (
          await ok<NotificationSettings>(
            owner.put('/notifications/settings/reminder', { reminderHoursBefore: 48 }),
          )
        ).reminderHoursBefore,
      ).toBe(48);
    });

    it("lets each staff member switch off what they do not want, and keeps every inbox its owner's", async () => {
      const { owner, tenantId, slug, wants } = await shop('Inbox Rentals');
      const other = await shop('Other Inbox Rentals');
      const manager = (await inviteAndAccept(t, owner, 'RENTAL_MANAGER')).browser;

      // The business also wants new bookings emailed to its staff.
      await owner
        .put('/notifications/settings/switches', {
          switches: [{ event: 'booking.new', channel: 'EMAIL', enabled: true }],
        })
        .expect(200);
      const mine = await ok<MyNotificationPreference[]>(
        manager.get('/notifications/my-preferences'),
      );
      const newBooking = mine.find((item) => item.key === 'booking.new')!;
      expect(newBooking.channels).toEqual([
        { channel: 'IN_APP', enabled: true, businessEnabled: true },
        { channel: 'EMAIL', enabled: true, businessEnabled: true },
      ]);
      // Only what this person could receive is offered.
      expect(mine.some((item) => item.key === 'subscription.expiring')).toBe(false);
      expect(mine.some((item) => item.key === 'booking.confirmed')).toBe(false);
      await manager
        .put('/notifications/my-preferences', {
          switches: [{ event: 'booking.new', channel: 'EMAIL', enabled: false }],
        })
        .expect(200);

      const { browser } = await shopper(slug);
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants()) as Promise<Reply<PortalBookingDetail>>,
        201,
      );
      const rows = await written(tenantId, 'booking.new');
      const managerId = manager.context!.user.id;
      expect(rows.filter((row) => row.userId === managerId).map((row) => row.channel)).toEqual([
        'IN_APP',
      ]);
      expect(
        rows
          .filter((row) => row.userId === owner.context!.user.id)
          .map((row) => row.channel)
          .sort(),
      ).toEqual(['EMAIL', 'IN_APP']);

      // The manager's inbox.
      expect(await ok<InboxSummary>(manager.get('/notifications/inbox/summary'))).toEqual({
        unread: 1,
      });
      const inbox = await ok<InboxNotification[]>(manager.get('/notifications/inbox'));
      expect(inbox).toMatchObject([
        { event: 'booking.new', link: `/app/bookings/${booking.id}`, readAt: null },
      ]);
      // Nobody else can mark it read: not a colleague, not another business, not the customer.
      const ownersCopy = (await ok<InboxNotification[]>(owner.get('/notifications/inbox')))[0]!;
      expect(ownersCopy.id).not.toBe(inbox[0]!.id);
      expect((await owner.post(`/notifications/inbox/${inbox[0]!.id}/read`, {})).status).toBe(404);
      expect((await other.owner.post(`/notifications/inbox/${inbox[0]!.id}/read`, {})).status).toBe(
        404,
      );
      expect(
        (await browser.post(`/portal/${slug}/notifications/${inbox[0]!.id}/read`, {})).status,
      ).toBe(404);
      expect(await ok<InboxNotification[]>(other.owner.get('/notifications/inbox'))).toEqual([]);
      expect(
        await ok<NotificationDelivery[]>(other.owner.get('/notifications/deliveries')),
      ).toEqual([]);
      const foreign = rows[0]!;
      expect((await other.owner.get(`/notifications/deliveries/${foreign.id}`)).status).toBe(404);
      expect(
        (await other.owner.post(`/notifications/deliveries/${foreign.id}/retry`, {})).status,
      ).toBe(404);

      expect(
        await ok<InboxSummary>(manager.post(`/notifications/inbox/${inbox[0]!.id}/read`, {})),
      ).toEqual({ unread: 0 });
      expect(
        await ok<InboxNotification[]>(manager.get('/notifications/inbox?unread=true')),
      ).toEqual([]);
      expect(await ok<InboxSummary>(owner.get('/notifications/inbox/summary'))).toEqual({
        unread: 1,
      });
      expect(await ok<InboxSummary>(owner.post('/notifications/inbox/read-all', {}))).toEqual({
        unread: 0,
      });

      // The customer's own messages, on the business's site.
      const second = await shopper(slug);
      const theirs = await ok<InboxNotification[]>(browser.get(`/portal/${slug}/notifications`));
      expect(theirs).toMatchObject([
        {
          event: 'booking.received',
          link: `/${slug}/account/bookings/${booking.id}`,
          readAt: null,
        },
      ]);
      expect(
        await ok<InboxNotification[]>(second.browser.get(`/portal/${slug}/notifications`)),
      ).toEqual([]);
      expect(
        (await second.browser.post(`/portal/${slug}/notifications/${theirs[0]!.id}/read`, {}))
          .status,
      ).toBe(404);
      expect(await ok<InboxSummary>(browser.get(`/portal/${slug}/notifications/summary`))).toEqual({
        unread: 1,
      });
      expect(
        await ok<InboxSummary>(
          browser.post(`/portal/${slug}/notifications/${theirs[0]!.id}/read`, {}),
        ),
      ).toEqual({ unread: 0 });
      // A customer's session opens no staff inbox, and a visitor none at all.
      expect((await browser.get('/notifications/inbox')).status).toBeGreaterThanOrEqual(401);
      expect((await new Browser(t).get(`/portal/${slug}/notifications`)).status).toBe(401);
    });
  });

  // -------------------------------------------------------------------------
  describe('reminders', () => {
    it('reminds once before a rental starts and before it is due, and says when it is overdue', async () => {
      const { owner, tenantId, slug, wants } = await shop('Reminder Rentals');
      const { browser } = await shopper(slug);
      const booking = await ok(
        browser.post(`/portal/${slug}/bookings`, wants('2027-03-01', '2027-03-03')) as Promise<
          Reply<PortalBookingDetail>
        >,
        201,
      );
      await ok(owner.post(`/bookings/${booking.id}/confirm`, {}), 200);
      const only = { tenantId };

      // Two days ahead: too early.
      let result = await queueReminders(t.platform, new Date(at('2027-02-27', '09:00')), only);
      expect(result).toMatchObject({ upcoming: 0, due: 0, overdue: 0 });
      // Inside the day before: one reminder, on the customer's channels.
      result = await queueReminders(t.platform, new Date(at('2027-02-28', '12:00')), only);
      expect(result.upcoming).toBe(2);
      result = await queueReminders(t.platform, new Date(at('2027-02-28', '18:00')), only);
      expect(result.upcoming).toBe(0);
      expect(brief(await written(tenantId, 'rental.upcoming'))).toEqual([
        'rental.upcoming EMAIL CUSTOMER',
        'rental.upcoming IN_APP CUSTOMER',
      ]);

      // Handed over; the customer then says no to reminder emails.
      const rental = await created<RentalDetail>(owner, '/rentals', {
        bookingId: booking.id,
        withoutContract: true,
        withoutPayment: true,
      });
      const profile = await ok<PortalProfile>(
        browser.put(`/portal/${slug}/notification-choice`, { notifyEmail: false }),
      );
      expect(profile).toMatchObject({ notifyEmail: false, notifySms: true });
      expect((await browser.put(`/portal/${slug}/notification-choice`, {})).status).toBe(422);

      result = await queueReminders(t.platform, new Date(at('2027-03-02', '12:00')), only);
      expect(result.due).toBe(1);
      expect(brief(await written(tenantId, 'rental.due'))).toEqual(['rental.due IN_APP CUSTOMER']);

      // Extended by a day: the new due time gets its own reminder.
      await ok(
        owner.post(`/rentals/${rental.id}/extend`, { newDueAt: at('2027-03-04', '09:00') }),
        200,
      );
      result = await queueReminders(t.platform, new Date(at('2027-03-03', '12:00')), only);
      expect(result.due).toBe(1);
      expect(await written(tenantId, 'rental.due')).toHaveLength(2);

      // Past due: the customer is told regardless of the reminder choice, and so are staff. Once.
      result = await queueReminders(t.platform, new Date(at('2027-03-04', '10:00')), only);
      expect(result.overdue).toBeGreaterThanOrEqual(3);
      result = await queueReminders(t.platform, new Date(at('2027-03-04', '16:00')), only);
      expect(result.overdue).toBe(0);
      expect(brief(await written(tenantId, 'rental.overdue'))).toEqual([
        'rental.overdue EMAIL CUSTOMER',
        'rental.overdue IN_APP CUSTOMER',
      ]);
      expect(brief(await written(tenantId, 'rental.overdue_staff'))).toContain(
        'rental.overdue_staff IN_APP STAFF',
      );
    });

    it('warns staff about an expiring customer document, a trial about to end, and billing trouble', async () => {
      const { owner, tenantId } = await shop('Warning Rentals');
      const cashier = await inviteAndAccept(t, owner, 'CASHIER');
      const customer = await created<{ id: string }>(owner, '/customers', {
        firstName: 'Carla',
        lastName: 'Reyes',
        phone: '09171234567',
      });
      const now = new Date();
      const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);
      const file = await t.platform.document.create({
        data: {
          tenantId,
          kind: 'CUSTOMER_DOCUMENT',
          status: 'READY',
          readyAt: new Date(),
          storageKey: `test/${randomUUID()}`,
          fileName: 'licence.png',
          mimeType: 'image/png',
          sizeBytes: 10,
          customerId: customer.id,
        },
      });
      await t.platform.customerDocument.create({
        data: {
          tenantId,
          customerId: customer.id,
          documentId: file.id,
          type: 'DRIVERS_LICENSE',
          expiresOn: inDays(5),
        },
      });
      const only = { tenantId };
      let result = await queueReminders(t.platform, now, only);
      expect(result.documents).toBeGreaterThanOrEqual(1);
      expect(result.trials).toBe(0);
      const documents = await written(tenantId, 'document.expiring');
      expect(documents[0]).toMatchObject({
        audience: 'STAFF',
        link: `/app/customers/${customer.id}`,
        userId: owner.context!.user.id,
      });
      expect(documents[0]!.body).toContain('Carla Reyes');
      expect(documents[0]!.body).toContain("driver's licence");
      expect((await queueReminders(t.platform, now, only)).documents).toBe(0);

      // A trial with two days left.
      const subscription = await t.platform.subscription.findUniqueOrThrow({ where: { tenantId } });
      expect(subscription.status).toBe('TRIALING');
      result = await queueReminders(
        t.platform,
        new Date(subscription.trialEndsAt!.getTime() - 2 * 86_400_000),
        only,
      );
      expect(result.trials).toBeGreaterThanOrEqual(1);
      const trial = await written(tenantId, 'subscription.expiring');
      expect(trial[0]!.body).toContain('free trial');
      expect(trial[0]).toMatchObject({ link: '/app/billing' });

      // An overdue subscription payment, raised by the billing run.
      const billing = await raiseBillingNotifications(t.platform, [
        { type: 'PAST_DUE', tenantId } as never,
      ]);
      expect(billing).toBeGreaterThanOrEqual(1);
      expect(
        await raiseBillingNotifications(t.platform, [{ type: 'PAST_DUE', tenantId } as never]),
      ).toBe(0);
      const failed = await written(tenantId, 'subscription.payment_failed');
      expect(failed[0]!.body).toContain('overdue');
      // Only people who can see billing are told.
      const cashierUser = await t.platform.user.findUniqueOrThrow({
        where: { email: cashier.email },
      });
      expect([...trial, ...failed, ...documents].some((row) => row.userId === cashierUser.id)).toBe(
        false,
      );
    });
  });
});
