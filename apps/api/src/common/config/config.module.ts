import { Global, Module } from '@nestjs/common';
import { apiEnvSchema, loadRootEnvFile, parseEnv, type ApiEnv } from '@rentflow/config/env';

export type { ApiEnv } from '@rentflow/config/env';

/** Injection token for the validated, typed environment. */
export const ENV = Symbol('ENV');

@Global()
@Module({
  providers: [
    {
      provide: ENV,
      useFactory: (): ApiEnv => {
        loadRootEnvFile();
        // Throws with a list of every invalid variable; the process must not
        // start with partial or invalid configuration.
        return parseEnv(apiEnvSchema);
      },
    },
  ],
  exports: [ENV],
})
export class ConfigModule {}
