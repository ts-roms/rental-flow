import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, setupOpenApi } from './app.setup.js';
import { ENV, type ApiEnv } from './common/config/config.module.js';
import { AppLogger } from './common/logging/app-logger.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    // Gateway notifications are verified against the exact bytes received.
    rawBody: true,
  });
  const env = app.get<ApiEnv>(ENV);
  const logger = app.get(AppLogger);

  configureApp(app);
  if (env.NODE_ENV !== 'production') setupOpenApi(app);
  app.enableShutdownHooks();

  await app.listen(env.API_PORT);
  logger.log(`API listening on port ${env.API_PORT}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  // The logger may not exist yet (for example when configuration is invalid),
  // so this is the one place that writes to stderr directly.
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
