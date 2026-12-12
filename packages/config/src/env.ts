import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0),
);

const postgresUrl = z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// URL');
const redisUrl = z.string().regex(/^rediss?:\/\//, 'must be a redis:// or rediss:// URL');

const aiProvider = z.enum(['heuristic', 'openai', 'anthropic', 'local']);

/** A signing secret: long enough to resist guessing. */
const secret = z.string().min(32, 'must be at least 32 characters');

/** Treats an empty variable (NAME=) the same as an unset one. */
const optionalString = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

const DEV_SECRET_PREFIX = 'dev-only';

/** Placeholder secrets from .env.example must never reach a deployed environment. */
function rejectDevSecrets(
  env: { NODE_ENV: string } & Record<string, unknown>,
  ctx: z.RefinementCtx,
  names: readonly string[],
): void {
  if (env.NODE_ENV !== 'staging' && env.NODE_ENV !== 'production') return;
  for (const name of names) {
    const value = env[name];
    if (typeof value === 'string' && value.includes(DEV_SECRET_PREFIX)) {
      ctx.addIssue({
        code: 'custom',
        path: [name],
        message: `must not be a "${DEV_SECRET_PREFIX}" placeholder in ${env.NODE_ENV}`,
      });
    }
  }
}

/**
 * `cloud`: the hosted service, with many businesses, subscriptions and
 * invoices. `onprem`: one customer's own server, with one business that is
 * entitled by a signed licence file. The same code runs both; on-premises
 * turns off public sign-up and subscription billing.
 */
const deploymentMode = z.enum(['cloud', 'onprem']).default('cloud');

export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  DEPLOYMENT_MODE: deploymentMode,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

/**
 * How text messages leave: `none` sends nothing (they are recorded as skipped),
 * `log` writes them to the worker's log, for development.
 */
const smsProvider = z.enum(['none', 'log']).default('none');

export const apiEnvSchema = baseEnvSchema
  .extend({
    API_PORT: port.default(4100),
    APP_URL: z.url(),
    /** Must match the worker's, so the settings page says truthfully whether texts go out. */
    SMS_PROVIDER: smsProvider,
    CORS_ORIGINS: csv.pipe(z.array(z.url()).min(1)),
    DATABASE_URL: postgresUrl,
    DATABASE_PLATFORM_URL: postgresUrl,
    REDIS_URL: redisUrl,
    DEFAULT_CURRENCY: z
      .string()
      .regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code')
      .default('PHP'),
    DEFAULT_TIMEZONE: z.string().min(1).default('Asia/Manila'),
    AI_ENABLED: booleanString.default(true),
    AI_PROVIDER: aiProvider.default('heuristic'),
    AI_FALLBACK_PROVIDER: aiProvider.default('heuristic'),
    AI_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.7),
    AI_MAX_RESPONSE_TOKENS: z.coerce.number().int().positive().default(1000),
    /**
     * What turns a spoken question into text. `browser`: the browser's own
     * speech recognition, which is free and sends no audio to this server.
     * `whisper`: the recording is sent here and transcribed by an
     * OpenAI-compatible speech-to-text service, which reads Filipino and mixed
     * English better. Needs VOICE_TRANSCRIBE_API_KEY.
     */
    VOICE_PROVIDER: z.enum(['browser', 'whisper']).default('browser'),
    VOICE_TRANSCRIBE_URL: z.url().default('https://api.openai.com/v1'),
    VOICE_TRANSCRIBE_MODEL: z.string().min(1).default('gpt-4o-mini-transcribe'),
    VOICE_TRANSCRIBE_API_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(8).optional(),
    ),
    /** An ISO 639-1 code such as "tl". Leave empty to let the service detect it. */
    VOICE_TRANSCRIBE_LANGUAGE: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(/^[a-z]{2}$/, 'must be a two-letter language code')
        .optional(),
    ),
    JWT_ACCESS_SECRET: secret,
    CSRF_SECRET: secret,
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Trusted reverse-proxy hops; decides which address counts as the client IP. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    /** Set to share cookies across subdomains, for example ".example.com". */
    COOKIE_DOMAIN: optionalString,
    /** S3-compatible object storage for private files. */
    S3_ENDPOINT: z.url(),
    /**
     * Where the API itself reaches the store, when that differs from the
     * address browsers use (S3_ENDPOINT), for example a container name behind
     * a reverse proxy. Signed links are always made for S3_ENDPOINT.
     */
    S3_INTERNAL_ENDPOINT: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.url().optional(),
    ),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(8),
    /** Needed by most self-hosted stores; hosted S3 uses virtual-host addressing. */
    S3_FORCE_PATH_STYLE: booleanString.default(false),
    /** How long a download or upload link stays valid. Keep it short. */
    STORAGE_URL_TTL_SECONDS: z.coerce.number().int().min(10).max(900).default(120),
    /** The largest file a person may upload. */
    STORAGE_MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(10),
    /**
     * The online payment gateway. `none`: only payments recorded by staff.
     * `sandbox` is a stand-in for development and tests; it moves no money.
     */
    PAYMENT_PROVIDER: z.enum(['none', 'sandbox']).default('none'),
    /** Signs and verifies gateway notifications. Required with a provider. */
    PAYMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
  })
  .superRefine((env, ctx) => {
    rejectDevSecrets(env, ctx, [
      'JWT_ACCESS_SECRET',
      'CSRF_SECRET',
      'DATABASE_URL',
      'DATABASE_PLATFORM_URL',
      'S3_SECRET_ACCESS_KEY',
      'PAYMENT_WEBHOOK_SECRET',
    ]);
    if (env.VOICE_PROVIDER === 'whisper' && !env.VOICE_TRANSCRIBE_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['VOICE_TRANSCRIBE_API_KEY'],
        message: 'is required when VOICE_PROVIDER is whisper',
      });
    }
    if (env.PAYMENT_PROVIDER !== 'none' && !env.PAYMENT_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message: 'is required when PAYMENT_PROVIDER is set',
      });
    }
    if (env.PAYMENT_PROVIDER === 'sandbox' && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'the sandbox provider moves no money and cannot be used in production',
      });
    }
  });

export const workerEnvSchema = baseEnvSchema.extend({
  REDIS_URL: redisUrl,
  /** The billing cycle spans every tenant, so it uses the platform role. */
  DATABASE_PLATFORM_URL: postgresUrl,
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: port,
  SMTP_SECURE: booleanString.default(false),
  SMTP_USER: optionalString,
  SMTP_PASSWORD: optionalString,
  MAIL_FROM: z.string().min(3),
  /** Where links in notification emails point. Without it, emails carry no link. */
  APP_URL: z.url().optional(),
  SMS_PROVIDER: smsProvider,
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

/**
 * Thrown when the process environment does not satisfy the schema.
 * The message lists variable names and reasons only — never values, so that
 * secrets cannot leak into logs.
 */
export class EnvValidationError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined> = process.env,
): z.infer<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  return result.data;
}

/** Walks up from `startDir` to the directory containing pnpm-workspace.yaml. */
export function findWorkspaceRoot(startDir: string = process.cwd()): string | undefined {
  let current = startDir;
  for (;;) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * Loads the workspace-root .env file when present. Variables already set in
 * the process environment win, so real deployments are never overridden by a
 * stray file.
 */
export function loadRootEnvFile(startDir: string = process.cwd()): string | undefined {
  const root = findWorkspaceRoot(startDir);
  if (!root) return undefined;
  const file = join(root, '.env');
  if (!existsSync(file)) return undefined;
  process.loadEnvFile(file);
  return file;
}
