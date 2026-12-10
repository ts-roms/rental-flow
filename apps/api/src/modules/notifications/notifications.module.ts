import { Global, Module } from '@nestjs/common';
import { InboxService } from './application/inbox.service.js';
import { NotificationSettingsService } from './application/notification-settings.service.js';
import { Notifier } from './application/notifier.service.js';
import {
  InboxController,
  NotificationSettingsController,
} from './http/notifications.controller.js';

/**
 * The notification engine's API side: raising events, a person's in-app list,
 * and what a business controls. Global, because every module that changes
 * something a person should hear about raises an event.
 */
@Global()
@Module({
  controllers: [InboxController, NotificationSettingsController],
  providers: [Notifier, InboxService, NotificationSettingsService],
  exports: [Notifier, InboxService],
})
export class NotificationsModule {}
