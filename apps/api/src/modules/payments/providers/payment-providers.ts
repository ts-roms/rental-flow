import { Inject, Injectable } from '@nestjs/common';
import type { PaymentConfig } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import type { PaymentProvider } from './payment-provider.js';
import { SandboxProvider } from './sandbox.provider.js';

/** The gateway this deployment uses, chosen by configuration. */
@Injectable()
export class PaymentProviders {
  private readonly provider: PaymentProvider | null;

  constructor(@Inject(ENV) env: ApiEnv) {
    this.provider =
      env.PAYMENT_PROVIDER === 'sandbox' && env.PAYMENT_WEBHOOK_SECRET
        ? new SandboxProvider(env.PAYMENT_WEBHOOK_SECRET)
        : null;
  }

  /** The configured gateway, or null when payments are recorded by hand only. */
  active(): PaymentProvider | null {
    return this.provider;
  }

  /** Only the configured gateway may send notifications. */
  byKey(key: string): PaymentProvider | null {
    return this.provider?.key === key ? this.provider : null;
  }

  config(): PaymentConfig {
    return {
      onlineProvider: this.provider?.key ?? null,
      onlineIsSandbox: this.provider?.sandbox ?? false,
    };
  }
}
