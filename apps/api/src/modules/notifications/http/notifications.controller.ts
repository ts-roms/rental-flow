import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  InboxSummary,
  MyNotificationPreference,
  NotificationDeliveryDetail,
  NotificationPreview,
  NotificationSettings,
} from '@rentflow/types';
import {
  idParamSchema,
  inboxQuerySchema,
  notificationDeliveryQuerySchema,
  notificationSwitchesSchema,
  notificationTargetSchema,
  notificationTemplateSchema,
  reminderSettingsSchema,
  type InboxQuery,
  type NotificationDeliveryQuery,
  type NotificationSwitchesInput,
  type NotificationTarget,
  type NotificationTemplateInput,
  type ReminderSettingsInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { InboxService } from '../application/inbox.service.js';
import { NotificationSettingsService } from '../application/notification-settings.service.js';

const idPipe = () => new ZodValidationPipe(idParamSchema);

/** A person's own in-app messages and switches. Any member of the business. */
@ApiTags('Notifications')
@Controller('notifications')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get('inbox')
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'The signed-in person’s own in-app messages, newest first.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(inboxQuerySchema)) query: InboxQuery,
  ) {
    const { items, pagination } = await this.inbox.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('inbox/summary')
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'How many of them are unread.' })
  summary(@CurrentPrincipal() principal: Principal): Promise<InboxSummary> {
    return this.inbox.summary(principal);
  }

  @Post('inbox/read-all')
  @HttpCode(200)
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Mark every message as read.' })
  readAll(@CurrentPrincipal() principal: Principal): Promise<InboxSummary> {
    return this.inbox.markRead(principal, null);
  }

  @Post('inbox/:id/read')
  @HttpCode(200)
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Mark one message as read.' })
  read(
    @CurrentPrincipal() principal: Principal,
    @Param('id', idPipe()) id: string,
  ): Promise<InboxSummary> {
    return this.inbox.markRead(principal, id);
  }

  @Get('my-preferences')
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'The notifications this person can receive, and their own switches.' })
  myPreferences(@CurrentPrincipal() principal: Principal): Promise<MyNotificationPreference[]> {
    return this.inbox.myPreferences(principal);
  }

  @Put('my-preferences')
  @RequirePermissions('tenant.read')
  @ApiOperation({ summary: 'Switch one’s own notifications on or off.' })
  setMyPreferences(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(notificationSwitchesSchema)) input: NotificationSwitchesInput,
  ): Promise<MyNotificationPreference[]> {
    return this.inbox.setMyPreferences(principal, input);
  }
}

/** What the business controls, and the record of what was sent. */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationSettingsController {
  constructor(private readonly settings: NotificationSettingsService) {}

  @Get('settings')
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Every notification, its switches, and its wording.' })
  read(): Promise<NotificationSettings> {
    return this.settings.settings();
  }

  @Put('settings/switches')
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Switch notifications on or off for the business, per channel.' })
  setSwitches(
    @Body(new ZodValidationPipe(notificationSwitchesSchema)) input: NotificationSwitchesInput,
  ): Promise<NotificationSettings> {
    return this.settings.setSwitches(input);
  }

  @Put('settings/reminder')
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'How long before a start or a due time customers are reminded.' })
  setReminder(
    @Body(new ZodValidationPipe(reminderSettingsSchema)) input: ReminderSettingsInput,
  ): Promise<NotificationSettings> {
    return this.settings.setReminder(input);
  }

  @Put('templates')
  @RequireFeature('notification_templates')
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Save the business’s own wording for one notification and channel.' })
  saveTemplate(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(notificationTemplateSchema)) input: NotificationTemplateInput,
  ): Promise<NotificationSettings> {
    return this.settings.saveTemplate(principal.userId, input);
  }

  @Post('templates/preview')
  @RequireFeature('notification_templates')
  @HttpCode(200)
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Show wording with example values. Nothing is saved or sent.' })
  preview(
    @Body(new ZodValidationPipe(notificationTemplateSchema)) input: NotificationTemplateInput,
  ): Promise<NotificationPreview> {
    return this.settings.preview(input);
  }

  @Delete('templates')
  @HttpCode(200)
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Go back to the built-in wording.' })
  resetTemplate(
    @Query(new ZodValidationPipe(notificationTargetSchema)) target: NotificationTarget,
  ): Promise<NotificationSettings> {
    return this.settings.resetTemplate(target);
  }

  @Get('deliveries')
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Messages written for this business, newest first.' })
  async deliveries(
    @Query(new ZodValidationPipe(notificationDeliveryQuerySchema)) query: NotificationDeliveryQuery,
  ) {
    const { items, pagination } = await this.settings.deliveries(query);
    return withMeta(items, { pagination });
  }

  @Get('deliveries/:id')
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'One message, with every delivery attempt.' })
  delivery(@Param('id', idPipe()) id: string): Promise<NotificationDeliveryDetail> {
    return this.settings.delivery(id);
  }

  @Post('deliveries/:id/retry')
  @HttpCode(200)
  @RequirePermissions('notifications.manage')
  @ApiOperation({ summary: 'Send a failed or skipped message again.' })
  retry(@Param('id', idPipe()) id: string): Promise<NotificationDeliveryDetail> {
    return this.settings.retry(id);
  }
}
