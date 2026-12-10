import { ApiError } from '@rentflow/sdk';
import { AiErrorCodes } from '@rentflow/types';
import { errorMessage, hasErrorCode } from '@/lib/errors';

export function isAssistantOff(error: unknown): boolean {
  return hasErrorCode(error, AiErrorCodes.AI_DISABLED);
}

/**
 * The message for a failed assistant request. The server's wording for a rate
 * limit does not say what the limit is, so the caller's own is added to it.
 */
export function assistantErrorMessage(error: unknown, limit: string): string {
  if (isAssistantOff(error)) {
    return 'The assistant is switched off, so it cannot answer right now.';
  }
  if (error instanceof ApiError && error.status === 429) return `${error.message} ${limit}`;
  return errorMessage(error);
}
