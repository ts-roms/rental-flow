import { Global, Module } from '@nestjs/common';
import { StorageDeletionService } from './storage-deletion.service.js';
import { StorageService } from './storage.service.js';

@Global()
@Module({
  providers: [StorageService, StorageDeletionService],
  exports: [StorageService, StorageDeletionService],
})
export class StorageModule {}
