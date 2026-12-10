import { Module } from '@nestjs/common';
import { DocumentsService } from './application/documents.service.js';
import { CustomerDocumentsController, DocumentsController } from './http/documents.controller.js';

@Module({
  controllers: [DocumentsController, CustomerDocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
