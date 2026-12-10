import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { PasswordService } from './password.service.js';
import { PrincipalService } from './principal.service.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { TokenService } from './token.service.js';

@Global()
@Module({
  providers: [
    PasswordService,
    TokenService,
    PrincipalService,
    // Order matters: authenticate first, then rate-limit (which may key on the user).
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [PasswordService, TokenService, PrincipalService],
})
export class SecurityModule {}
