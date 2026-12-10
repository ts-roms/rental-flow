import { Global, Module } from '@nestjs/common';
import { PlatformPrismaService } from './platform-prisma.service.js';
import { PrismaService } from './prisma.service.js';
import { TenantDb } from './tenant-db.service.js';

@Global()
@Module({
  providers: [PrismaService, PlatformPrismaService, TenantDb],
  exports: [PrismaService, PlatformPrismaService, TenantDb],
})
export class DatabaseModule {}
