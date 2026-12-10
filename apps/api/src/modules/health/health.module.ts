import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service.js';
import { RedisService } from '../../common/redis/redis.service.js';
import {
  HEALTH_INDICATORS,
  HealthService,
  type HealthIndicator,
} from './application/health.service.js';
import { HealthController } from './http/health.controller.js';

@Module({
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: HEALTH_INDICATORS,
      inject: [PrismaService, RedisService],
      useFactory: (prisma: PrismaService, redis: RedisService): HealthIndicator[] => [
        { name: 'database', ping: () => prisma.ping() },
        { name: 'redis', ping: () => redis.ping() },
      ],
    },
  ],
})
export class HealthModule {}
