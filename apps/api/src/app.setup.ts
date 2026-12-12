import { VersioningType, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json } from 'express';
import helmet from 'helmet';
import { ENV, type ApiEnv } from './common/config/config.module.js';
import { requestContextMiddleware } from './common/http/request-context.middleware.js';
import { AppLogger } from './common/logging/app-logger.js';
import { originCheckMiddleware } from './common/security/origin.middleware.js';

export const API_PREFIX = 'api';
export const API_DEFAULT_VERSION = '1';
export const OPENAPI_PATH = 'api/docs';

/** Health probes are unversioned and live outside the /api prefix. */
const UNPREFIXED_ROUTES = ['health/live', 'health/ready'];

/** The routes that accept a whole file or recording in the request body. */
const LARGE_BODY_ROUTES = [
  `/${API_PREFIX}/v${API_DEFAULT_VERSION}/products/import`,
  `/${API_PREFIX}/v${API_DEFAULT_VERSION}/assets/import`,
  `/${API_PREFIX}/v${API_DEFAULT_VERSION}/ai/transcribe`,
];

/**
 * HTTP configuration shared by the real server and by tests, so that tests
 * exercise the same middleware, prefix, and versioning as production.
 */
export function configureApp(app: INestApplication): void {
  const env = app.get<ApiEnv>(ENV);
  const logger = app.get(AppLogger);

  app.useLogger(logger);
  // Decides what `req.ip` is: with N trusted proxies, the Nth address from the
  // right of X-Forwarded-For. With 0, the header is ignored and cannot be spoofed.
  (app.getHttpAdapter().getInstance() as { set(name: string, value: unknown): void }).set(
    'trust proxy',
    env.TRUST_PROXY,
  );
  // Only the CSV imports (capped at 900,000 characters by their schema) and
  // spoken questions (capped by theirs) may send a large body. They are parsed here, first; every other route gets the
  // small limit below, so a large body is refused before it is read into memory.
  app.use(LARGE_BODY_ROUTES, json({ limit: '1mb' }));
  (app as NestExpressApplication).useBodyParser('json', { limit: '100kb' });
  app.use(requestContextMiddleware(logger));
  app.use(
    helmet({
      // The interactive API documentation needs inline assets; it is only
      // mounted outside production, where the strict default policy applies.
      contentSecurityPolicy: env.NODE_ENV === 'production' ? undefined : false,
    }),
  );
  app.enableCors({
    origin: env.CORS_ORIGINS,
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  });
  app.use(originCheckMiddleware(env.CORS_ORIGINS));
  app.setGlobalPrefix(API_PREFIX, { exclude: UNPREFIXED_ROUTES });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_DEFAULT_VERSION });
}

export function setupOpenApi(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('RentFlow API')
    .setDescription(
      'Universal rental management platform. All business endpoints are under /api/v1.',
    )
    .setVersion('1')
    .addCookieAuth('rf_access')
    .build();
  SwaggerModule.setup(OPENAPI_PATH, app, SwaggerModule.createDocument(app, config));
}
