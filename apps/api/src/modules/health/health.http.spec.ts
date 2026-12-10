import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { stubEnv } from '../../../test/test-env.js';
import { ENV } from '../../common/config/config.module.js';
import { PlatformPrismaService } from '../../common/database/platform-prisma.service.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { RedisService } from '../../common/redis/redis.service.js';
import { MailService } from '../mail/mail.service.js';
import { HEALTH_INDICATORS, type HealthIndicator } from './application/health.service.js';

let app: INestApplication | undefined;

/** Boots the real AppModule and HTTP pipeline with the two infrastructure clients replaced. */
async function createApp(indicators: HealthIndicator[]): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue(stubEnv)
    .overrideProvider(PrismaService)
    .useValue({})
    .overrideProvider(PlatformPrismaService)
    .useValue({})
    .overrideProvider(RedisService)
    .useValue({})
    .overrideProvider(MailService)
    .useValue({})
    .overrideProvider(HEALTH_INDICATORS)
    .useValue(indicators)
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

const up = (name: string): HealthIndicator => ({ name, ping: async () => undefined });
const down = (name: string, message: string): HealthIndicator => ({
  name,
  ping: async () => {
    throw new Error(message);
  },
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('health endpoints', () => {
  it('GET /health/live returns the success envelope', async () => {
    const server = (await createApp([])).getHttpServer();
    const response = await request(server).get('/health/live').expect(200);
    expect(response.body.data.status).toBe('ok');
    expect(typeof response.body.data.uptimeSeconds).toBe('number');
  });

  it('GET /health/ready reports every dependency when all are up', async () => {
    const server = (await createApp([up('database'), up('redis')])).getHttpServer();
    const response = await request(server).get('/health/ready').expect(200);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.checks.database.status).toBe('up');
    expect(response.body.data.checks.redis.status).toBe('up');
  });

  it('GET /health/ready returns 503 naming the failed dependency without leaking its error', async () => {
    const server = (
      await createApp([up('database'), down('redis', 'ECONNREFUSED redis://:s3cret@10.1.2.3')])
    ).getHttpServer();
    const response = await request(server).get('/health/ready').expect(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.body.error.details).toEqual([
      { path: 'redis', code: 'DOWN', message: 'redis is unavailable' },
    ]);
    expect(JSON.stringify(response.body)).not.toContain('s3cret');
    expect(JSON.stringify(response.body)).not.toContain('10.1.2.3');
  });

  it('health routes are not served under the /api prefix', async () => {
    const server = (await createApp([])).getHttpServer();
    await request(server).get('/api/v1/health/live').expect(404);
  });
});

describe('HTTP pipeline', () => {
  it('returns the error envelope with a request ID for unknown routes', async () => {
    const server = (await createApp([])).getHttpServer();
    const response = await request(server).get('/api/v1/does-not-exist').expect(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
  });

  it('echoes a safe upstream request ID and replaces an unsafe one', async () => {
    const server = (await createApp([])).getHttpServer();
    const kept = await request(server).get('/health/live').set('X-Request-Id', 'edge-12345678');
    expect(kept.headers['x-request-id']).toBe('edge-12345678');
    const replaced = await request(server).get('/health/live').set('X-Request-Id', 'x y z');
    expect(replaced.headers['x-request-id']).not.toBe('x y z');
  });

  it('sets security headers', async () => {
    const server = (await createApp([])).getHttpServer();
    const response = await request(server).get('/health/live');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('allows credentialed CORS only for configured origins', async () => {
    const server = (await createApp([])).getHttpServer();
    const allowed = await request(server)
      .get('/health/live')
      .set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const denied = await request(server).get('/health/live').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
