import { Module } from '@nestjs/common';
import { CategoriesService } from './application/categories.service.js';
import { ProductsTransferService } from './application/products-transfer.service.js';
import { ProductsService } from './application/products.service.js';
import {
  CategoriesController,
  ProductsController,
  PublicBusinessTypesController,
} from './http/catalog.controller.js';

@Module({
  controllers: [PublicBusinessTypesController, CategoriesController, ProductsController],
  providers: [CategoriesService, ProductsService, ProductsTransferService],
})
export class CatalogModule {}
