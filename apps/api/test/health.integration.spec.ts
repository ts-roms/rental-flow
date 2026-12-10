import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { ENV, type ApiEnv } from '../src/common/config/config.module.js';
import { PrismaService } from '../src/common/database/prisma.service.js';

/**
 * Runs against the real PostgreSQL and Redis (`pnpm infra:up`, `pnpm db:deploy`).
 * Nothing is stubbed.
 */
describe('API against real infrastructure', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health/ready reports the database and Redis as up', async () => {
    const response = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(response.body.data.checks.database.status).toBe('up');
    expect(response.body.data.checks.redis.status).toBe('up');
  });

  it('the runtime connection is the row-level-security role, not an owner or superuser', async () => {
    const prisma = app.get(PrismaService);
    const rows = await prisma.client.$queryRaw<
      { current_user: string; rolsuper: boolean; rolbypassrls: boolean }[]
    >`SELECT current_user::text, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(rows).toEqual([{ current_user: 'rentflow_app', rolsuper: false, rolbypassrls: false }]);
  });

  it('the runtime role cannot write platform tables or change the schema', async () => {
    const prisma = app.get(PrismaService);
    await expect(
      prisma.client.platformSetting.create({ data: { key: 'integration-probe', value: 1 } }),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      prisma.client.$executeRawUnsafe('CREATE TABLE integration_probe (id int)'),
    ).rejects.toThrow(/permission denied/i);
  });

  it('the required PostgreSQL extensions are installed', async () => {
    const prisma = app.get(PrismaService);
    const rows = await prisma.client.$queryRaw<{ extname: string }[]>`
      SELECT extname::text FROM pg_extension WHERE extname IN ('btree_gist', 'pg_trgm', 'citext') ORDER BY extname`;
    expect(rows.map((row) => row.extname)).toEqual(['btree_gist', 'citext', 'pg_trgm']);
  });

  it('uses the tenant defaults required by the specification', () => {
    const env = app.get<ApiEnv>(ENV);
    expect(env.DEFAULT_CURRENCY).toBe('PHP');
    expect(env.DEFAULT_TIMEZONE).toBe('Asia/Manila');
    expect(env.AI_PROVIDER).toBe('heuristic');
  });
});
