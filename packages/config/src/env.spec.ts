import { describe, expect, it } from 'vitest';
import { EnvValidationError, apiEnvSchema, parseEnv, workerEnvSchema } from './env.js';

const validApiEnv = {
  APP_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000, https://example.test',
  DATABASE_URL: 'postgresql://app:secret-app@localhost:5440/rentflow',
  DATABASE_PLATFORM_URL: 'postgresql://platform:secret-platform@localhost:5440/rentflow',
  REDIS_URL: 'redis://localhost:6380',
  JWT_ACCESS_SECRET: 'unit-test-access-secret-0123456789abcdef',
  CSRF_SECRET: 'unit-test-csrf-secret-0123456789abcdef00',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET: 'unit-test',
  S3_ACCESS_KEY_ID: 'unit-test',
  S3_SECRET_ACCESS_KEY: 'unit-test-storage-secret',
};

describe('parseEnv(apiEnvSchema)', () => {
  it('applies the documented defaults', () => {
    const env = parseEnv(apiEnvSchema, validApiEnv);
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4100);
    expect(env.DEFAULT_CURRENCY).toBe('PHP');
    expect(env.DEFAULT_TIMEZONE).toBe('Asia/Manila');
    expect(env.AI_ENABLED).toBe(true);
    expect(env.AI_PROVIDER).toBe('heuristic');
    expect(env.AI_FALLBACK_PROVIDER).toBe('heuristic');
    expect(env.AI_CONFIDENCE_THRESHOLD).toBe(0.7);
    expect(env.AI_MAX_RESPONSE_TOKENS).toBe(1000);
  });

  it('keeps speech in the browser unless the transcription service is set up', () => {
    expect(parseEnv(apiEnvSchema, validApiEnv).VOICE_PROVIDER).toBe('browser');
    expect(() => parseEnv(apiEnvSchema, { ...validApiEnv, VOICE_PROVIDER: 'whisper' })).toThrow(
      /VOICE_TRANSCRIBE_API_KEY/,
    );
    const env = parseEnv(apiEnvSchema, {
      ...validApiEnv,
      VOICE_PROVIDER: 'whisper',
      VOICE_TRANSCRIBE_API_KEY: 'test-key-12345',
      VOICE_TRANSCRIBE_LANGUAGE: '',
    });
    expect(env.VOICE_PROVIDER).toBe('whisper');
    expect(env.VOICE_TRANSCRIBE_LANGUAGE).toBeUndefined();
  });

  it('splits and trims CORS origins', () => {
    const env = parseEnv(apiEnvSchema, validApiEnv);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000', 'https://example.test']);
  });

  it('coerces numeric and boolean strings', () => {
    const env = parseEnv(apiEnvSchema, {
      ...validApiEnv,
      API_PORT: '8080',
      AI_ENABLED: 'false',
      AI_CONFIDENCE_THRESHOLD: '0.85',
    });
    expect(env.API_PORT).toBe(8080);
    expect(env.AI_ENABLED).toBe(false);
    expect(env.AI_CONFIDENCE_THRESHOLD).toBe(0.85);
  });

  it('rejects missing required variables and names each one', () => {
    let caught: unknown;
    try {
      parseEnv(apiEnvSchema, {});
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    const problems = (caught as EnvValidationError).problems.join('\n');
    for (const name of ['APP_URL', 'CORS_ORIGINS', 'DATABASE_URL', 'REDIS_URL']) {
      expect(problems).toContain(name);
    }
  });

  it('never includes values in the error message', () => {
    let caught: unknown;
    try {
      parseEnv(apiEnvSchema, { ...validApiEnv, DATABASE_URL: 'mysql://root:super-secret@db/x' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as Error).message).toContain('DATABASE_URL');
    expect((caught as Error).message).not.toContain('super-secret');
  });

  it.each([
    ['API_PORT', '70000'],
    ['AI_CONFIDENCE_THRESHOLD', '1.5'],
    ['AI_PROVIDER', 'unknown'],
    ['DEFAULT_CURRENCY', 'pesos'],
    ['CORS_ORIGINS', 'not-a-url'],
    ['NODE_ENV', 'prod'],
  ])('rejects invalid %s', (name, value) => {
    expect(() => parseEnv(apiEnvSchema, { ...validApiEnv, [name]: value })).toThrow(
      EnvValidationError,
    );
  });
});

describe('secrets', () => {
  it('rejects a signing secret shorter than 32 characters', () => {
    expect(() => parseEnv(apiEnvSchema, { ...validApiEnv, JWT_ACCESS_SECRET: 'short' })).toThrow(
      EnvValidationError,
    );
  });

  it('accepts placeholder secrets in development', () => {
    const env = parseEnv(apiEnvSchema, {
      ...validApiEnv,
      CSRF_SECRET: 'dev-only-csrf-secret-change-me-000000000000',
    });
    expect(env.NODE_ENV).toBe('development');
  });

  it.each(['staging', 'production'])('rejects placeholder secrets in %s', (NODE_ENV) => {
    let caught: unknown;
    try {
      parseEnv(apiEnvSchema, {
        ...validApiEnv,
        NODE_ENV,
        JWT_ACCESS_SECRET: 'dev-only-access-secret-change-me-0000000000',
        DATABASE_URL: 'postgresql://rentflow_app:dev-only-app@db:5432/rentflow',
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    const problems = (caught as EnvValidationError).problems.join('; ');
    expect(problems).toContain('JWT_ACCESS_SECRET');
    expect(problems).toContain('DATABASE_URL');
    expect(problems).not.toContain('CSRF_SECRET');
  });
});

describe('parseEnv(workerEnvSchema)', () => {
  const validWorkerEnv = {
    REDIS_URL: 'rediss://cache.internal:6379',
    DATABASE_PLATFORM_URL: 'postgresql://platform:secret-platform@localhost:5440/rentflow',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    MAIL_FROM: 'RentFlow <no-reply@rentflow.local>',
  };

  it('requires only what the worker uses', () => {
    const env = parseEnv(workerEnvSchema, validWorkerEnv);
    expect(env.REDIS_URL).toBe('rediss://cache.internal:6379');
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('needs the platform database for the billing cycle', () => {
    const { DATABASE_PLATFORM_URL: _omitted, ...withoutDatabase } = validWorkerEnv;
    expect(() => parseEnv(workerEnvSchema, withoutDatabase)).toThrow(/DATABASE_PLATFORM_URL/);
  });

  it('treats empty SMTP credentials as unset', () => {
    const env = parseEnv(workerEnvSchema, { ...validWorkerEnv, SMTP_USER: '', SMTP_PASSWORD: '' });
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.SMTP_PASSWORD).toBeUndefined();
  });
});

describe('payment gateway settings', () => {
  const secret = 'unit-test-webhook-secret-0123456789abcdef';

  it('defaults to no gateway and needs no secret', () => {
    expect(parseEnv(apiEnvSchema, validApiEnv).PAYMENT_PROVIDER).toBe('none');
  });

  it('requires a signing secret once a gateway is chosen', () => {
    expect(() => parseEnv(apiEnvSchema, { ...validApiEnv, PAYMENT_PROVIDER: 'sandbox' })).toThrow(
      EnvValidationError,
    );
    expect(
      parseEnv(apiEnvSchema, {
        ...validApiEnv,
        PAYMENT_PROVIDER: 'sandbox',
        PAYMENT_WEBHOOK_SECRET: secret,
      }).PAYMENT_PROVIDER,
    ).toBe('sandbox');
  });

  it('refuses the stand-in gateway in production', () => {
    expect(() =>
      parseEnv(apiEnvSchema, {
        ...validApiEnv,
        NODE_ENV: 'production',
        PAYMENT_PROVIDER: 'sandbox',
        PAYMENT_WEBHOOK_SECRET: secret,
      }),
    ).toThrow(EnvValidationError);
  });
});

describe('deployment mode', () => {
  const validWorkerEnv = {
    REDIS_URL: 'redis://localhost:6380',
    DATABASE_PLATFORM_URL: 'postgresql://platform:secret-platform@localhost:5440/rentflow',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    MAIL_FROM: 'RentFlow <no-reply@example.test>',
  };

  it('is the hosted service unless set otherwise', () => {
    expect(parseEnv(apiEnvSchema, validApiEnv).DEPLOYMENT_MODE).toBe('cloud');
    expect(parseEnv(workerEnvSchema, validWorkerEnv).DEPLOYMENT_MODE).toBe('cloud');
  });

  it('accepts on-premises for the API and the worker', () => {
    const onprem = { DEPLOYMENT_MODE: 'onprem' };
    expect(parseEnv(apiEnvSchema, { ...validApiEnv, ...onprem }).DEPLOYMENT_MODE).toBe('onprem');
    expect(parseEnv(workerEnvSchema, { ...validWorkerEnv, ...onprem }).DEPLOYMENT_MODE).toBe(
      'onprem',
    );
  });

  it('refuses a misspelt mode instead of falling back to the hosted service', () => {
    expect(() => parseEnv(apiEnvSchema, { ...validApiEnv, DEPLOYMENT_MODE: 'on-prem' })).toThrow(
      EnvValidationError,
    );
  });
});
