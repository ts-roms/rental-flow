import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AiChatReply,
  AiConversationDetail,
  AiMessageInfo,
  AiRecommendationInfo,
  AiStatus,
  AiTranscript,
} from '@rentflow/types';
import {
  aiChatSchema,
  aiConversationQuerySchema,
  aiFeedbackSchema,
  aiTranscribeSchema,
  aiRecommendationQuerySchema,
  aiRecommendationResolveSchema,
  idParamSchema,
  totalPages,
  type AiChatInput,
  type AiConversationQuery,
  type AiFeedbackInput,
  type AiTranscribeInput,
  type AiRecommendationQuery,
  type AiRecommendationResolveInput,
} from '@rentflow/validation';
import type { Principal } from '../../../common/http/request-context.js';
import { withMeta } from '../../../common/http/response-envelope.interceptor.js';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import {
  CurrentPrincipal,
  RateLimit,
  RequireFeature,
  RequirePermissions,
} from '../../../common/security/decorators.js';
import { AiService } from '../application/ai.service.js';
import { ConversationService } from '../application/conversation.service.js';
import { FeedbackService } from '../application/feedback.service.js';
import { TranscriptionService } from '../application/transcription.service.js';
import { RecommendationService } from '../application/recommendation.service.js';

const MINUTE = 60;
const id = () => new ZodValidationPipe(idParamSchema);

/**
 * The assistant. It needs a plan that includes it and the `ai.use`
 * permission, and it answers only from records the person asking may see. It
 * reads: nothing here changes a booking, a payment, a price or stock.
 */
@ApiTags('AI assistant')
@Controller('ai')
@RequireFeature('ai_assistant')
@RequirePermissions('ai.use')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly conversations: ConversationService,
    private readonly feedback: FeedbackService,
    private readonly recommendations: RecommendationService,
    private readonly transcription: TranscriptionService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Whether the assistant is on, what answers it, and questions to try.' })
  status(@CurrentPrincipal() principal: Principal): AiStatus {
    return this.ai.status(principal);
  }

  @Post('chat')
  @HttpCode(200)
  @RateLimit({ name: 'ai-chat', by: 'user', limit: 30, windowSeconds: MINUTE })
  @ApiOperation({ summary: 'Ask a question. Starts a conversation unless one is given.' })
  chat(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(aiChatSchema)) body: AiChatInput,
  ): Promise<AiChatReply> {
    return this.ai.chat(principal, body);
  }

  @Post('transcribe')
  @HttpCode(200)
  // Replaces the assistant's own check for this route, which ensureVoiceAllowed repeats.
  @RequireFeature('voice_transcription')
  @RateLimit({ name: 'ai-transcribe', by: 'user', limit: 20, windowSeconds: MINUTE })
  @ApiOperation({ summary: 'Turn a recorded question into text. Nothing is stored.' })
  transcribe(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(aiTranscribeSchema)) body: AiTranscribeInput,
  ): Promise<AiTranscript> {
    this.ai.ensureVoiceAllowed(principal);
    return this.transcription.transcribe(body);
  }

  @Get('conversations')
  @ApiOperation({ summary: 'Your own conversations, the latest first.' })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(aiConversationQuerySchema)) query: AiConversationQuery,
  ) {
    const { items, total } = await this.conversations.list(principal, query);
    return withMeta(items, {
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: totalPages(total, query.pageSize),
      },
    });
  }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'One of your conversations with its messages.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) id: string,
  ): Promise<AiConversationDetail> {
    return this.conversations.get(principal, id);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete one of your conversations and its messages.' })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', id()) id: string): Promise<void> {
    return this.conversations.remove(principal, id);
  }

  @Post('messages/:id/feedback')
  @HttpCode(200)
  @ApiOperation({ summary: 'Say whether an answer helped.' })
  rate(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) id: string,
    @Body(new ZodValidationPipe(aiFeedbackSchema)) body: AiFeedbackInput,
  ): Promise<AiMessageInfo> {
    return this.feedback.rate(principal, id, body);
  }

  @Get('recommendations')
  @ApiOperation({ summary: 'Suggestions your role covers, by status.' })
  listRecommendations(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(aiRecommendationQuerySchema)) query: AiRecommendationQuery,
  ): Promise<AiRecommendationInfo[]> {
    this.ai.ensureEnabled();
    return this.recommendations.list(principal, query);
  }

  @Post('recommendations/refresh')
  @HttpCode(200)
  @RateLimit({ name: 'ai-recommendations', by: 'user', limit: 10, windowSeconds: 10 * MINUTE })
  @ApiOperation({ summary: 'Work the suggestions out again from the records as they are now.' })
  refresh(@CurrentPrincipal() principal: Principal): Promise<AiRecommendationInfo[]> {
    this.ai.ensureEnabled();
    return this.recommendations.refresh(principal);
  }

  @Post('recommendations/:id/resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a suggestion dismissed or done. Nothing else changes.' })
  resolve(
    @CurrentPrincipal() principal: Principal,
    @Param('id', id()) id: string,
    @Body(new ZodValidationPipe(aiRecommendationResolveSchema)) body: AiRecommendationResolveInput,
  ): Promise<AiRecommendationInfo> {
    this.ai.ensureEnabled();
    return this.recommendations.resolve(principal, id, body);
  }
}
