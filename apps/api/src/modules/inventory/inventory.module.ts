import { Module } from '@nestjs/common';
import { AssetsTransferService } from './application/assets-transfer.service.js';
import { AssetsService } from './application/assets.service.js';
import { InventoryDashboardService } from './application/inventory-dashboard.service.js';
import { ResourcesService } from './application/resources.service.js';
import { StockService } from './application/stock.service.js';
import {
  AssetsController,
  ResourcesController,
  StockController,
} from './http/inventory.controller.js';

@Module({
  controllers: [AssetsController, StockController, ResourcesController],
  providers: [
    AssetsService,
    AssetsTransferService,
    StockService,
    ResourcesService,
    InventoryDashboardService,
  ],
})
export class InventoryModule {}
