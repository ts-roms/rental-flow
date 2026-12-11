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
  BusinessTypeAllowance,
  BusinessTypeInfo,
  CategoryDetail,
  CategoryInfo,
  CategoryTemplateInfo,
  ImportResult,
  ProductDetail,
} from '@rentflow/types';
import {
  catalogStatusSchema,
  categoryFromTemplateSchema,
  categorySchema,
  createAttributeSchema,
  csvImportSchema,
  idParamSchema,
  productLinksSchema,
  productQuerySchema,
  productSchema,
  productStatusSchema,
  updateAttributeSchema,
  variantSchema,
  type CatalogStatusInput,
  type CategoryFromTemplateInput,
  type CategoryInput,
  type CreateAttributeInput,
  type CsvImportInput,
  type ProductInput,
  type ProductLinksInput,
  type ProductQuery,
  type ProductStatusInput,
  type UpdateAttributeInput,
  type VariantInput,
} from '@rentflow/validation';
import type { ZodType } from 'zod';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CloudOnly,
  CurrentPrincipal,
  Public,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { CategoriesService } from '../application/categories.service.js';
import { ProductsTransferService } from '../application/products-transfer.service.js';
import { ProductsService } from '../application/products.service.js';

const BUSINESS_TYPES = {
  name: 'public-business-types',
  by: 'ip',
  limit: 120,
  windowSeconds: 60,
} as const;

/** For the sign-up form, before anyone has an account. Sign-up exists only on the hosted service. */
@ApiTags('Public site')
@CloudOnly()
@Controller('public/business-types')
export class PublicBusinessTypesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @Public()
  @RateLimit(BUSINESS_TYPES)
  @ApiOperation({ summary: 'The kinds of rental business a new business can choose from.' })
  list(): BusinessTypeInfo[] {
    return this.categories.businessTypes();
  }
}

const id = () => new ZodValidationPipe(idParamSchema);
const body = <S extends ZodType>(schema: S) => new ZodValidationPipe(schema);

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'Every category and subcategory.' })
  list(): Promise<CategoryInfo[]> {
    return this.categories.list();
  }

  @Get('templates')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'Ready-made categories that can be added in one step.' })
  templates(): CategoryTemplateInfo[] {
    return this.categories.templates();
  }

  @Get('business-type-allowance')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'How many business types are in use and how many the plan allows.' })
  businessTypeAllowance(): Promise<BusinessTypeAllowance> {
    return this.categories.businessTypeAllowance();
  }

  @Post()
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Create a category.' })
  create(@Body(body(categorySchema)) input: CategoryInput): Promise<CategoryDetail> {
    return this.categories.create(input);
  }

  @Post('from-template')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Create a category and its attributes from a template.' })
  createFromTemplate(
    @Body(body(categoryFromTemplateSchema)) input: CategoryFromTemplateInput,
  ): Promise<CategoryDetail> {
    return this.categories.createFromTemplate(input);
  }

  @Get(':id')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'A category with its own and inherited attributes.' })
  get(@Param('id', id()) categoryId: string): Promise<CategoryDetail> {
    return this.categories.get(categoryId);
  }

  @Put(':id')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Change a category.' })
  update(
    @Param('id', id()) categoryId: string,
    @Body(body(categorySchema)) input: CategoryInput,
  ): Promise<CategoryDetail> {
    return this.categories.update(categoryId, input);
  }

  @Patch(':id/status')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Archive or restore a category.' })
  updateStatus(
    @Param('id', id()) categoryId: string,
    @Body(body(catalogStatusSchema)) input: CatalogStatusInput,
  ): Promise<CategoryDetail> {
    return this.categories.updateStatus(categoryId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Delete a category that has no products or subcategories.' })
  remove(@Param('id', id()) categoryId: string): Promise<void> {
    return this.categories.remove(categoryId);
  }

  @Post(':id/attributes')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Add an attribute to a category.' })
  createAttribute(
    @Param('id', id()) categoryId: string,
    @Body(body(createAttributeSchema)) input: CreateAttributeInput,
  ): Promise<CategoryDetail> {
    return this.categories.createAttribute(categoryId, input);
  }

  @Put(':id/attributes/:attributeId')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Change an attribute. Its key, type, and scope are fixed.' })
  updateAttribute(
    @Param('id', id()) categoryId: string,
    @Param('attributeId', id()) attributeId: string,
    @Body(body(updateAttributeSchema)) input: UpdateAttributeInput,
  ): Promise<CategoryDetail> {
    return this.categories.updateAttribute(categoryId, attributeId, input);
  }

  @Delete(':id/attributes/:attributeId')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Delete an attribute and the values stored for it.' })
  removeAttribute(
    @Param('id', id()) categoryId: string,
    @Param('attributeId', id()) attributeId: string,
  ): Promise<CategoryDetail> {
    return this.categories.removeAttribute(categoryId, attributeId);
  }
}

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly transfer: ProductsTransferService,
  ) {}

  @Get()
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'Products, with search, filters, sorting, and stock totals.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(body(productQuerySchema)) query: ProductQuery,
  ) {
    const { items, pagination } = await this.products.list(principal, query);
    return withMeta(items, { pagination });
  }

  @Get('export')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'Every product as CSV text.' })
  exportCsv(): Promise<{ filename: string; csv: string }> {
    return this.transfer.exportCsv();
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermissions('catalog.manage')
  @RateLimit({ name: 'products-import', limit: 10, windowSeconds: 60, by: 'user' })
  @ApiOperation({ summary: 'Create products from CSV text. All rows or none.' })
  importCsv(@Body(body(csvImportSchema)) input: CsvImportInput): Promise<ImportResult> {
    return this.transfer.importCsv(input);
  }

  @Post()
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Create a product.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body(body(productSchema)) input: ProductInput,
  ): Promise<ProductDetail> {
    return this.products.create(principal, input);
  }

  @Get(':id')
  @RequirePermissions('catalog.read')
  @ApiOperation({ summary: 'A product with its attributes, variants, and links.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
  ): Promise<ProductDetail> {
    return this.products.get(principal, productId);
  }

  @Put(':id')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Change a product.' })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Body(body(productSchema)) input: ProductInput,
  ): Promise<ProductDetail> {
    return this.products.update(principal, productId, input);
  }

  @Patch(':id/status')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Publish, unpublish, or archive a product.' })
  updateStatus(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Body(body(productStatusSchema)) input: ProductStatusInput,
  ): Promise<ProductDetail> {
    return this.products.updateStatus(principal, productId, input);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Delete a product that has no inventory history.' })
  remove(@Param('id', id()) productId: string): Promise<void> {
    return this.products.remove(productId);
  }

  @Post(':id/variants')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Add a variant.' })
  createVariant(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Body(body(variantSchema)) input: VariantInput,
  ): Promise<ProductDetail> {
    return this.products.createVariant(principal, productId, input);
  }

  @Put(':id/variants/:variantId')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Change a variant.' })
  updateVariant(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Param('variantId', id()) variantId: string,
    @Body(body(variantSchema)) input: VariantInput,
  ): Promise<ProductDetail> {
    return this.products.updateVariant(principal, productId, variantId, input);
  }

  @Delete(':id/variants/:variantId')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Delete a variant that has no inventory history.' })
  removeVariant(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Param('variantId', id()) variantId: string,
  ): Promise<ProductDetail> {
    return this.products.removeVariant(principal, productId, variantId);
  }

  @Put(':id/links')
  @RequirePermissions('catalog.manage')
  @ApiOperation({ summary: 'Replace bundle components, accessories, and add-ons.' })
  setLinks(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) productId: string,
    @Body(body(productLinksSchema)) input: ProductLinksInput,
  ): Promise<ProductDetail> {
    return this.products.setLinks(principal, productId, input);
  }
}
