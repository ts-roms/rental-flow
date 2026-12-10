import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  CustomerDocumentInfo,
  DocumentDownloadInfo,
  DocumentInfo,
  DownloadLink,
  UploadTicket,
} from '@rentflow/types';
import {
  customerDocumentSchema,
  documentQuerySchema,
  idParamSchema,
  uploadRequestSchema,
  type CustomerDocumentInput,
  type DocumentQuery,
  type UploadRequestInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { DocumentsService } from '../application/documents.service.js';

const id = () => new ZodValidationPipe(idParamSchema);

/**
 * Files. Each route asks only for a signed-in member of the business; the
 * service decides by the kind of file and what it belongs to, because one
 * route serves photographs, attachments, agreements, and customer documents.
 */
@ApiTags('Documents')
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermissions()
  @ApiOperation({ summary: 'Files of one booking.' })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(documentQuerySchema)) query: DocumentQuery,
  ): Promise<DocumentInfo[]> {
    if (!principal.permissions.has('rentals.read') && !principal.permissions.has('bookings.read')) {
      return Promise.resolve([]);
    }
    return this.documents.list(principal, query);
  }

  @Post('uploads')
  @RequirePermissions()
  @RateLimit({ name: 'document-upload', limit: 120, windowSeconds: 60, by: 'user' })
  @ApiOperation({ summary: 'Reserve a file and get a short-lived link to upload it to.' })
  requestUpload(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(uploadRequestSchema)) input: UploadRequestInput,
  ): Promise<UploadTicket> {
    return this.documents.requestUpload(principal, input);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions()
  @ApiOperation({ summary: 'Confirm that the upload arrived.' })
  complete(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) documentId: string,
  ): Promise<DocumentInfo> {
    return this.documents.complete(principal, documentId);
  }

  @Get(':id/download')
  @RequirePermissions()
  @RateLimit({ name: 'document-download', limit: 120, windowSeconds: 60, by: 'user' })
  @ApiOperation({ summary: 'A short-lived link to the file. Each request is recorded.' })
  download(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) documentId: string,
  ): Promise<DownloadLink> {
    return this.documents.download(principal, documentId);
  }

  @Get(':id/downloads')
  @RequirePermissions()
  @ApiOperation({ summary: 'Who has been given a link to the file.' })
  downloads(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) documentId: string,
  ): Promise<DocumentDownloadInfo[]> {
    return this.documents.downloads(principal, documentId);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions()
  @ApiOperation({ summary: 'Remove an attachment or an unused photograph.' })
  remove(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) documentId: string,
  ): Promise<void> {
    return this.documents.remove(principal, documentId);
  }
}

@ApiTags('Customers')
@Controller('customers/:customerId/documents')
export class CustomerDocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'Identity and other documents on file for a customer.' })
  list(@Param('customerId', id()) customerId: string): Promise<CustomerDocumentInfo[]> {
    return this.documents.customerDocuments(customerId);
  }

  @Post()
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'File an uploaded document under a customer.' })
  add(
    @Param('customerId', id()) customerId: string,
    @Body(new ZodValidationPipe(customerDocumentSchema)) input: CustomerDocumentInput,
  ): Promise<CustomerDocumentInfo[]> {
    return this.documents.addCustomerDocument(customerId, input);
  }

  @Post(':id/verify')
  @HttpCode(200)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Mark a document as checked against the original.' })
  verify(
    @CurrentPrincipal() principal: Principal,
    @Param('customerId', id()) customerId: string,
    @Param('id', id()) documentId: string,
  ): Promise<CustomerDocumentInfo[]> {
    return this.documents.verifyCustomerDocument(principal, customerId, documentId, true);
  }

  @Delete(':id/verify')
  @HttpCode(200)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Undo the verification of a document.' })
  unverify(
    @CurrentPrincipal() principal: Principal,
    @Param('customerId', id()) customerId: string,
    @Param('id', id()) documentId: string,
  ): Promise<CustomerDocumentInfo[]> {
    return this.documents.verifyCustomerDocument(principal, customerId, documentId, false);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Remove a customer document and its file.' })
  remove(
    @Param('customerId', id()) customerId: string,
    @Param('id', id()) documentId: string,
  ): Promise<void> {
    return this.documents.removeCustomerDocument(customerId, documentId);
  }
}
