import type { LivenessReport, ReadinessReport } from '@rentflow/types';
import { z } from 'zod';

export const healthCheckResultSchema = z.object({
  status: z.enum(['up', 'down']),
  latencyMs: z.number().nonnegative().optional(),
});

export const livenessReportSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().nonnegative(),
}) satisfies z.ZodType<LivenessReport>;

export const readinessReportSchema = z.object({
  status: z.literal('ok'),
  checks: z.record(z.string(), healthCheckResultSchema),
}) satisfies z.ZodType<ReadinessReport>;
