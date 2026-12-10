import type { ApiErrorBody } from '@rentflow/types';
import { z } from 'zod';

export const apiErrorDetailSchema = z.object({
  path: z.string().optional(),
  code: z.string().optional(),
  message: z.string(),
});

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(apiErrorDetailSchema).optional(),
    requestId: z.string().optional(),
  }),
}) satisfies z.ZodType<ApiErrorBody>;
