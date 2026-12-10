import type { ApiResponseSchemaHost } from '@nestjs/swagger';
import { z } from 'zod';

type OpenApiSchema = NonNullable<ApiResponseSchemaHost['schema']>;

/** Converts a shared Zod schema to an OpenAPI schema, so docs cannot drift from validation. */
export function zodToOpenApi(schema: z.ZodType): OpenApiSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'output',
  }) as Record<string, unknown>;
  return rest as OpenApiSchema;
}

/** OpenAPI schema for a successful response: the payload inside the `data` envelope. */
export function envelopeOf(schema: z.ZodType): OpenApiSchema {
  return {
    type: 'object',
    required: ['data'],
    properties: { data: zodToOpenApi(schema) },
  } as OpenApiSchema;
}
