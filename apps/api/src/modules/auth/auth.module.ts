import { Module } from '@nestjs/common';
import { AccountService } from './application/account.service.js';
import { AuthService } from './application/auth.service.js';
import { InvitationAcceptanceService } from './application/invitation-acceptance.service.js';
import { SessionService } from './application/session.service.js';
import { AuthController } from './http/auth.controller.js';
import { IdentityRepository } from './infrastructure/identity.repository.js';
import { SessionRepository } from './infrastructure/session.repository.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AccountService,
    SessionService,
    InvitationAcceptanceService,
    IdentityRepository,
    SessionRepository,
  ],
  // The public booking site signs customers up and in with the same accounts.
  exports: [AccountService, SessionService],
})
export class AuthModule {}
