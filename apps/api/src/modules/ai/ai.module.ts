import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { AiProviderFactory } from './application/ai-provider.factory.js';
import { AiService } from './application/ai.service.js';
import { ContextRetrievalService } from './application/context-retrieval.service.js';
import { ConversationService } from './application/conversation.service.js';
import { FeedbackService } from './application/feedback.service.js';
import { HeuristicProvider } from './application/heuristic.provider.js';
import { TranscriptionService } from './application/transcription.service.js';
import { RecommendationService } from './application/recommendation.service.js';
import { RentflowVoiceAdapter } from './application/rentflow-voice.adapter.js';
import { AiController } from './http/ai.controller.js';

/**
 * The assistant: questions answered from the business's own records by fixed
 * rules, private conversations, feedback on answers, and suggestions. The
 * intent detector, rule engine, response generator and confidence scorer are
 * plain functions under `domain/`.
 */
@Module({
  imports: [ReportsModule, PaymentsModule, BookingsModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiProviderFactory,
    HeuristicProvider,
    ContextRetrievalService,
    ConversationService,
    FeedbackService,
    RecommendationService,
    RentflowVoiceAdapter,
    TranscriptionService,
  ],
  exports: [RentflowVoiceAdapter],
})
export class AiModule {}
