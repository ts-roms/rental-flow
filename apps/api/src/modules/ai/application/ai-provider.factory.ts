import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AiProviderName } from '@rentflow/types';
import { ENV, type ApiEnv } from '../../../common/config/config.module.js';
import type { AiProvider } from './ai-provider.js';
import { HeuristicProvider } from './heuristic.provider.js';

/**
 * Picks the provider named by AI_PROVIDER. Only `heuristic` exists today.
 * `openai`, `anthropic` and `local` are accepted settings with no
 * implementation yet: choosing one falls back to AI_FALLBACK_PROVIDER, then to
 * the built-in rules, and says so in the log. Adding one means writing a class
 * that implements AiProvider and listing it here.
 */
@Injectable()
export class AiProviderFactory {
  private readonly logger = new Logger(AiProviderFactory.name);
  private readonly providers: Partial<Record<AiProviderName, AiProvider>>;
  private warned = false;

  constructor(
    heuristic: HeuristicProvider,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {
    this.providers = { heuristic };
  }

  current(): AiProvider {
    const asked = this.providers[this.env.AI_PROVIDER];
    if (asked) return asked;
    const fallback = this.providers[this.env.AI_FALLBACK_PROVIDER] ?? this.providers.heuristic!;
    if (!this.warned) {
      this.warned = true;
      this.logger.warn(
        `AI_PROVIDER=${this.env.AI_PROVIDER} is not implemented. Using ${fallback.name} instead.`,
      );
    }
    return fallback;
  }
}
