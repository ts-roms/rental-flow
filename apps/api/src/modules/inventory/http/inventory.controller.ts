import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AssetDetail,
  BalanceInfo,
  ImportResult,
  InventoryDashboard,
  ResourceDetail,
} from '@rentflow/types';
import {
  assetConditionSchema,
  assetQuerySchema,
  assetRetireSchema,
  assetStatusSchema,
  assetTransferSchema,
  balanceQuerySchema,
  createAssetSchema,
  createResourceSchema,
  csvImportSchema,
  idParamSchema,
  inventoryDashboardQuerySchema,
  movementQuerySchema,
  resourceQuerySchema,
  resourceScheduleSchema,
  resourceStatusSchema,
  stockAdjustSchema,
  stockAvailabilitySchema,
  stockReceiveSchema,
  stockTransferSchema,
  stockWriteOffSchema,
  updateAssetSchema,
  updateResourceSchema,
  type AssetConditionInput,
  type AssetQuery,
  type AssetRetireInput,
  type AssetStatusInput,
  type InventoryDashboardQuery,
  type AssetTransferInput,
  type BalanceQuery,
  type CreateAssetInput,
  type CreateResourceInput,
  type CsvImportInput,
  type MovementQuery,
  type ResourceQuery,
  type ResourceScheduleInput,
  type ResourceStatusInput,
  type StockAdjustInput,
  type StockAvailabilityInput,
  type StockReceiveInput,
  type StockTransferInput,
  type StockWriteOffInput,
  type UpdateAssetInput,
  type UpdateResourceInput,
} from '@rentflow/validation';
import type { ZodType } from 'zod';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { AssetsTransferService } from '../application/assets-transfer.service.js';
import { AssetsService } from '../application/assets.service.js';
import { InventoryDashboardService } from '../application/inventory-dashboard.service.js';
import { ResourcesService } from '../application/resources.service.js';
import { StockService } from '../application/stock.service.js';

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

@ApiTags('Assets')
@Controller('assets')
export class AssetsController {
  constructor(
    private readonly assets: AssetsService,
    private readonly transfers: AssetsTransferService,
  ) {}

  @Get()
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'Individually tracked items, with search and filters.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(assetQuerySchema)) query: AssetQuery,
  ) {
    const { items, pagination } = await this.assets.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('export')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'Every asset the caller can see, as CSV text.' })
  exportCsv(@CurrentPrincipal() principal: Principal): Promise<{ filename: string; csv: string }> {
    return this.transfers.exportCsv(principal);
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @RateLimit({ name: 'assets-import', limit: 10, windowSeconds: 60, by: 'user' })
  @ApiOperation({ summary: 'Register assets from CSV text. All rows or none.' })
  importCsv(
    @CurrentPrincipal() principal: Principal,
    @Body(body(csvImportSchema)) input: CsvImportInput,
  ): Promise<ImportResult> {
    return this.transfers.importCsv(principal, input);
  }

  @Post()
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Register an asset.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(createAssetSchema)) input: CreateAssetInput,
  ): Promise<AssetDetail> {
    return this.assets.create(principal, input);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'An asset with its attributes, condition history, and movements.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
  ): Promise<AssetDetail> {
    return this.assets.get(principal, assetId);
  }

  @Put(':id')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Change an asset’s details.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
    @Body(body(updateAssetSchema)) input: UpdateAssetInput,
  ): Promise<AssetDetail> {
    return this.assets.update(principal, assetId, input);
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Set whether the asset can be put to work.' })
  setStatus(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
    @Body(body(assetStatusSchema)) input: AssetStatusInput,
  ): Promise<AssetDetail> {
    return this.assets.setStatus(principal, assetId, input);
  }

  @Post(':id/condition')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Record the asset’s physical condition.' })
  recordCondition(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
    @Body(body(assetConditionSchema)) input: AssetConditionInput,
  ): Promise<AssetDetail> {
    return this.assets.recordCondition(principal, assetId, input);
  }

  @Post(':id/transfer')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Move the asset to another branch.' })
  transfer(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
    @Body(body(assetTransferSchema)) input: AssetTransferInput,
  ): Promise<AssetDetail> {
    return this.assets.transfer(principal, assetId, input);
  }

  @Post(':id/retire')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Retire the asset for good.' })
  retire(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) assetId: string,
    @Body(body(assetRetireSchema)) input: AssetRetireInput,
  ): Promise<AssetDetail> {
    return this.assets.retire(principal, assetId, input);
  }
}

@ApiTags('Inventory')
@Controller('inventory')
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly overview: InventoryDashboardService,
  ) {}

  @Get('dashboard')
  @RequirePermissions('inventory.read')
  @ApiOperation({
    summary:
      'Every figure on the inventory dashboard: units by state, value, movement by month, and what needs attention.',
  })
  dashboard(
    @CurrentPrincipal() principal: Principal,
    @Query(body(inventoryDashboardQuerySchema)) query: InventoryDashboardQuery,
  ): Promise<InventoryDashboard> {
    return this.overview.dashboard(principal, query);
  }

  @Get('balances')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'Counted stock per product, variant, and branch.' })
  async balances(
    @CurrentPrincipal() principal: Principal,
    @Query(body(balanceQuerySchema)) query: BalanceQuery,
  ) {
    const { items, pagination } = await this.stock.balances(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('movements')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'History of every change to stock and assets.' })
  async movements(
    @CurrentPrincipal() principal: Principal,
    @Query(body(movementQuerySchema)) query: MovementQuery,
  ) {
    const { items, pagination } = await this.stock.movements(principal, query);
    return withMeta(items, { pagination });
  }

  @Post('receive')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Add units to a branch.' })
  receive(
    @CurrentPrincipal() principal: Principal,
    @Body(body(stockReceiveSchema)) input: StockReceiveInput,
  ): Promise<BalanceInfo> {
    return this.stock.receive(principal, input);
  }

  @Post('adjust')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Set the total to a counted figure.' })
  adjust(
    @CurrentPrincipal() principal: Principal,
    @Body(body(stockAdjustSchema)) input: StockAdjustInput,
  ): Promise<BalanceInfo> {
    return this.stock.adjust(principal, input);
  }

  @Post('write-off')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Remove units for good.' })
  writeOff(
    @CurrentPrincipal() principal: Principal,
    @Body(body(stockWriteOffSchema)) input: StockWriteOffInput,
  ): Promise<BalanceInfo> {
    return this.stock.writeOff(principal, input);
  }

  @Post('transfer')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Move units between branches.' })
  transfer(
    @CurrentPrincipal() principal: Principal,
    @Body(body(stockTransferSchema)) input: StockTransferInput,
  ): Promise<BalanceInfo> {
    return this.stock.transfer(principal, input);
  }

  @Post('availability')
  @HttpCode(200)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Hold units back from renting, or return them.' })
  setAvailability(
    @CurrentPrincipal() principal: Principal,
    @Body(body(stockAvailabilitySchema)) input: StockAvailabilityInput,
  ): Promise<BalanceInfo> {
    return this.stock.setAvailability(principal, input);
  }
}

@ApiTags('Resources')
@Controller('resources')
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'Bookable resources such as courts and halls.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(resourceQuerySchema)) query: ResourceQuery,
  ) {
    const { items, pagination } = await this.resources.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Post()
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Add a resource.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(createResourceSchema)) input: CreateResourceInput,
  ): Promise<ResourceDetail> {
    return this.resources.create(principal, input);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'A resource with its attributes and weekly schedule.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) resourceId: string,
  ): Promise<ResourceDetail> {
    return this.resources.get(principal, resourceId);
  }

  @Put(':id')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Change a resource.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) resourceId: string,
    @Body(body(updateResourceSchema)) input: UpdateResourceInput,
  ): Promise<ResourceDetail> {
    return this.resources.update(principal, resourceId, input);
  }

  @Patch(':id/status')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Activate, deactivate, or put a resource under maintenance.' })
  updateStatus(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) resourceId: string,
    @Body(body(resourceStatusSchema)) input: ResourceStatusInput,
  ): Promise<ResourceDetail> {
    return this.resources.updateStatus(principal, resourceId, input);
  }

  @Put(':id/schedule')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Replace the weekly schedule.' })
  setSchedule(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) resourceId: string,
    @Body(body(resourceScheduleSchema)) input: ResourceScheduleInput,
  ): Promise<ResourceDetail> {
    return this.resources.setSchedule(principal, resourceId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Delete a resource.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) resourceId: string,
  ): Promise<void> {
    return this.resources.remove(principal, resourceId);
  }
}
