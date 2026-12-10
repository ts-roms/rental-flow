import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { findWorkspaceRoot, loadRootEnvFile } from '@rentflow/config/env';
import { passwordSchema, slugify, tenantSlugSchema } from '@rentflow/validation';
import { SeedError } from './log.js';

export const DEMO_BUSINESS_NAME = 'Demo Rentals';
/** Reserved for testing (RFC 2606): mail to it can never leave the machine. */
const DEMO_MAIL_DOMAIN = 'demo.rentflow.test';

export const HELP = `Fills the local development stack with one demo rental business.

Usage: pnpm demo:seed [flags]

  --copy               Seed another copy when the demo business already exists.
                       It gets the next free name: "Demo Rentals 2", "Demo Rentals 3", ...
  --name "<name>"      Use this business name instead of "${DEMO_BUSINESS_NAME}".
                       The address of the public site follows from the name.
  --historic-payments  Record each payment on the day it would have been taken.
                       The ledger still posts on the day the seed runs, so revenue
                       by period and collections by period will then differ.
  --allow-remote       Seed an API that is not on this machine. Never in production.
  --help               Show this text.

Environment (all optional):
  DEMO_SEED_API_URL    The API to seed. Default: NEXT_PUBLIC_API_URL, then http://localhost:4100.
  DEMO_SEED_WEB_URL    Where the web app answers. Default: APP_URL, then http://localhost:3000.
  DEMO_SEED_MAIL_URL   Mailpit's HTTP address. Default: http://localhost:8025.
  DEMO_SEED_PASSWORD   The password of every demo sign-in. Default: a random one.
`;

export interface SeedConfig {
  apiOrigin: string;
  webOrigin: string;
  mailOrigin: string;
  /** The name asked for with --name, if any. */
  requestedName: string | undefined;
  copy: boolean;
  historicPayments: boolean;
  /** One password for every demo sign-in. Never printed; written to the logins file only. */
  password: string;
  passwordWasGenerated: boolean;
  platformDatabaseUrl: string;
  redisUrl: string;
  workspaceRoot: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** True for a host that can only be this machine or a development name. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.test');
}

function origin(value: string, name: string): string {
  if (!URL.canParse(value)) throw new SeedError(`${name} is not a valid URL.`);
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SeedError(`${name} must be an http or https URL.`);
  }
  return url.origin;
}

function required(name: 'DATABASE_PLATFORM_URL' | 'REDIS_URL'): string {
  const value = process.env[name];
  if (!value) throw new SeedError(`${name} is not set. Copy .env.example to .env first.`);
  return value;
}

/** A password that passes the product's own policy: letters, digits, long, and random. */
function generatedPassword(): string {
  return `Demo-${randomBytes(15).toString('base64url')}-${(randomBytes(2).readUInt16BE(0) % 90) + 10}`;
}

/**
 * Reads flags and environment, and refuses anything that is not a development
 * stack. Returns null when only the help text was asked for.
 */
export function resolveConfig(argv: readonly string[]): SeedConfig | null {
  let flags;
  try {
    flags = parseArgs({
      args: [...argv],
      options: {
        copy: { type: 'boolean', default: false },
        name: { type: 'string' },
        'historic-payments': { type: 'boolean', default: false },
        'allow-remote': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    throw new SeedError(`${error instanceof Error ? error.message : String(error)}\n\n${HELP}`);
  }
  if (flags.help) return null;

  loadRootEnvFile();
  if (process.env.NODE_ENV === 'production') {
    throw new SeedError(
      'NODE_ENV is production. Demo data is for development only and is never seeded there.',
    );
  }

  const apiOrigin = origin(
    process.env.DEMO_SEED_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4100',
    'DEMO_SEED_API_URL',
  );
  if (!isLocalHost(new URL(apiOrigin).hostname) && !flags['allow-remote']) {
    throw new SeedError(
      `The API at ${apiOrigin} is not on this machine. Demo data is meant for local development; pass --allow-remote if this really is a development stack.`,
    );
  }

  const requestedName = flags.name?.trim();
  if (requestedName !== undefined) {
    if (requestedName.length < 2 || requestedName.length > 100) {
      throw new SeedError('--name must be 2 to 100 characters long.');
    }
    if (!tenantSlugSchema.safeParse(slugify(requestedName)).success) {
      throw new SeedError('--name must give a usable address: use letters and numbers.');
    }
    if (flags.copy) throw new SeedError('Use --copy or --name, not both.');
  }

  const fromEnv = process.env.DEMO_SEED_PASSWORD;
  const password = fromEnv && fromEnv.length > 0 ? fromEnv : generatedPassword();
  const policy = passwordSchema.safeParse(password);
  if (!policy.success) {
    throw new SeedError(
      `DEMO_SEED_PASSWORD does not meet the password policy: ${policy.error.issues[0]?.message ?? 'choose another'}.`,
    );
  }

  const workspaceRoot = findWorkspaceRoot();
  if (!workspaceRoot) throw new SeedError('Run this from inside the RentFlow repository.');

  return {
    apiOrigin,
    webOrigin: origin(
      process.env.DEMO_SEED_WEB_URL ?? process.env.APP_URL ?? 'http://localhost:3000',
      'DEMO_SEED_WEB_URL',
    ),
    mailOrigin: origin(
      process.env.DEMO_SEED_MAIL_URL ?? 'http://localhost:8025',
      'DEMO_SEED_MAIL_URL',
    ),
    requestedName,
    copy: flags.copy,
    historicPayments: flags['historic-payments'],
    password,
    passwordWasGenerated: !(fromEnv && fromEnv.length > 0),
    platformDatabaseUrl: required('DATABASE_PLATFORM_URL'),
    redisUrl: required('REDIS_URL'),
    workspaceRoot,
  };
}

/** The slug the API will give a business of this name. */
export const slugOf = (businessName: string): string =>
  slugify(businessName).slice(0, 40).replace(/-+$/, '');

/**
 * Demo addresses. The first demo business uses the plain test domain; a copy
 * puts its own address in front, because a sign-in email is unique across
 * the whole platform.
 */
export function mailDomainFor(slug: string): string {
  return slug === slugOf(DEMO_BUSINESS_NAME) ? DEMO_MAIL_DOMAIN : `${slug}.${DEMO_MAIL_DOMAIN}`;
}

/** The git-ignored file the demo sign-ins are written to. */
export function loginsFileFor(config: SeedConfig, slug: string): string {
  const name = slug === slugOf(DEMO_BUSINESS_NAME) ? 'demo-logins.txt' : `demo-logins-${slug}.txt`;
  return join(config.workspaceRoot, name);
}
