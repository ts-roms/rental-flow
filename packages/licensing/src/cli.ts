#!/usr/bin/env node
/**
 * The supplier's licence tool. It is not part of the product: a customer's
 * server never runs it and never holds a private key.
 *
 *   licence keygen  --kid <key id> --out <private key file>
 *   licence issue   --key <private key file> --kid <key id> --customer <name>
 *                   --expires <YYYY-MM-DD> [--edition <name>] [--features all|a,b,c]
 *                   [--max-users N] [--max-branches N] [--max-bookings N]
 *                   [--max-storage-mb N] [--max-business-types N] [--grace-days N] [--starts <YYYY-MM-DD>]
 *                   [--reference <text>] [--note <text>] [--out <licence file>]
 *   licence issue   --dev ...        sign with the committed development key
 *   licence inspect <licence file>   show what a licence says and whether this
 *                                    build would accept it
 *
 * A limit that is left out is unlimited. The private key is read from a file
 * and never printed.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { FEATURE_KEYS } from '@rentflow/types';
import { DEV_PRIVATE_KEY } from './dev-key.js';
import { LICENCE_VERSION, type LicencePayload } from './format.js';
import { DEV_KEY_ID, PRODUCTION_PUBLIC_KEYS, trustedKeys } from './keys.js';
import { generateSigningKeyPair, publicKeyOf, signLicence } from './sign.js';
import { evaluateLicence } from './state.js';
import { verifyLicence } from './verify.js';

const out = (line: string) => process.stdout.write(`${line}\n`);

class UsageError extends Error {}

function required(value: string | undefined, flag: string): string {
  if (!value || value.trim() === '') throw new UsageError(`--${flag} is required.`);
  return value.trim();
}

function count(value: string | undefined, flag: string): number | null {
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) throw new UsageError(`--${flag} must be a whole number.`);
  return Number(value);
}

/** A calendar date means the end of that day (expiry) or its start, in UTC. */
function day(value: string, flag: string, end: boolean): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new UsageError(`--${flag} must be YYYY-MM-DD.`);
  const parsed = new Date(`${value}T${end ? '23:59:59' : '00:00:00'}Z`);
  if (Number.isNaN(parsed.getTime())) throw new UsageError(`--${flag} is not a real date.`);
  return parsed.toISOString();
}

function keygen(args: string[]): void {
  const { values } = parseArgs({
    args,
    options: { kid: { type: 'string' }, out: { type: 'string' } },
  });
  const kid = required(values.kid, 'kid');
  const file = required(values.out, 'out');
  if (kid === DEV_KEY_ID)
    throw new UsageError(`"${DEV_KEY_ID}" is reserved for the development key.`);
  if (existsSync(file)) throw new UsageError(`${file} already exists; it will not be overwritten.`);
  const pair = generateSigningKeyPair();
  writeFileSync(file, pair.privateKeyPem, { mode: 0o600, flag: 'wx' });
  out(`Private key written to ${file}. Keep it out of the repository and back it up:`);
  out('whoever holds it can issue licences, and without it you cannot renew any.');
  out('');
  out('Add this line to PRODUCTION_PUBLIC_KEYS in packages/licensing/src/keys.ts,');
  out('then rebuild the images:');
  out('');
  out(`  '${kid}': '${pair.publicKey}',`);
}

function issue(args: string[]): void {
  const { values } = parseArgs({
    args,
    options: {
      key: { type: 'string' },
      kid: { type: 'string' },
      dev: { type: 'boolean', default: false },
      customer: { type: 'string' },
      reference: { type: 'string' },
      edition: { type: 'string', default: 'Enterprise' },
      expires: { type: 'string' },
      starts: { type: 'string' },
      'grace-days': { type: 'string', default: '14' },
      features: { type: 'string', default: 'all' },
      'max-users': { type: 'string' },
      'max-branches': { type: 'string' },
      'max-bookings': { type: 'string' },
      'max-storage-mb': { type: 'string' },
      'max-business-types': { type: 'string' },
      note: { type: 'string' },
      out: { type: 'string' },
    },
  });

  let privateKey: string;
  let kid: string;
  if (values.dev) {
    if (values.key || values.kid)
      throw new UsageError('--dev cannot be combined with --key or --kid.');
    privateKey = DEV_PRIVATE_KEY;
    kid = DEV_KEY_ID;
  } else {
    privateKey = readFileSync(required(values.key, 'key'), 'utf8');
    kid = required(values.kid, 'kid');
    const expected = PRODUCTION_PUBLIC_KEYS[kid];
    if (expected === undefined) {
      process.stderr.write(
        `Warning: key id "${kid}" is not listed in keys.ts, so no build made from this source will accept the licence.\n`,
      );
    } else if (expected !== publicKeyOf(privateKey)) {
      throw new UsageError(`The private key does not match the public key listed as "${kid}".`);
    }
  }

  const requested = required(values.features, 'features');
  const features =
    requested === 'all'
      ? [...FEATURE_KEYS]
      : requested === 'none'
        ? []
        : requested.split(',').map((key) => key.trim());
  const unknown = features.filter((key) => !(FEATURE_KEYS as string[]).includes(key));
  if (unknown.length > 0) {
    throw new UsageError(
      `Unknown feature: ${unknown.join(', ')}. Known: ${FEATURE_KEYS.join(', ')}.`,
    );
  }

  const now = new Date();
  const payload: LicencePayload = {
    v: LICENCE_VERSION,
    id: randomUUID(),
    kid,
    customer: {
      name: required(values.customer, 'customer'),
      ...(values.reference ? { reference: values.reference } : {}),
    },
    edition: required(values.edition, 'edition'),
    issuedAt: now.toISOString(),
    ...(values.starts ? { notBefore: day(values.starts, 'starts', false) } : {}),
    expiresAt: day(required(values.expires, 'expires'), 'expires', true),
    graceDays: count(values['grace-days'], 'grace-days') ?? 14,
    features,
    limits: {
      maxUsers: count(values['max-users'], 'max-users'),
      maxBranches: count(values['max-branches'], 'max-branches'),
      maxBookingsPerMonth: count(values['max-bookings'], 'max-bookings'),
      maxStorageMb: count(values['max-storage-mb'], 'max-storage-mb'),
      maxBusinessTypes: count(values['max-business-types'], 'max-business-types'),
    },
    ...(values.note ? { note: values.note } : {}),
  };

  const licence = signLicence(payload, privateKey);
  if (values.out) {
    writeFileSync(values.out, `${licence}\n`);
    process.stderr.write(
      `Licence ${payload.id} for ${payload.customer.name}, valid until ${payload.expiresAt}, written to ${values.out}.\n`,
    );
  } else {
    out(licence);
  }
  if (values.dev) {
    process.stderr.write(
      'Signed with the DEVELOPMENT key: accepted only where NODE_ENV is development or test.\n',
    );
  }
}

function inspect(args: string[]): void {
  const file = args[0];
  if (!file) throw new UsageError('Give the licence file to inspect.');
  const keys = trustedKeys('development');
  const result = verifyLicence(readFileSync(file, 'utf8'), keys);
  if (!result.ok) {
    out(`Rejected (${result.reason}): ${result.message}`);
    process.exitCode = 2;
    return;
  }
  const { licence } = result;
  const evaluation = evaluateLicence(licence, new Date());
  const unlimited = (value: number | null) => (value === null ? 'unlimited' : String(value));
  out(`Licence        ${licence.id}`);
  out(
    `Customer       ${licence.customer.name}${licence.customer.reference ? ` (${licence.customer.reference})` : ''}`,
  );
  out(`Edition        ${licence.edition}`);
  out(
    `Signed with    ${licence.keyId}${licence.keyId === DEV_KEY_ID ? '  (DEVELOPMENT key: refused in production)' : ''}`,
  );
  out(`Issued         ${licence.issuedAt.toISOString()}`);
  out(`Starts         ${licence.notBefore.toISOString()}`);
  out(`Expires        ${licence.expiresAt.toISOString()}`);
  out(`Grace          ${licence.graceDays} days, until ${evaluation.graceEndsAt.toISOString()}`);
  out(`State today    ${evaluation.state}`);
  out(`Users          ${unlimited(licence.limits.maxUsers)}`);
  out(`Branches       ${unlimited(licence.limits.maxBranches)}`);
  out(`Bookings/month ${unlimited(licence.limits.maxBookingsPerMonth)}`);
  out(`Storage (MB)   ${unlimited(licence.limits.maxStorageMb)}`);
  out(`Business types ${unlimited(licence.limits.maxBusinessTypes)}`);
  out(`Features       ${licence.features.join(', ') || '(none)'}`);
  if (licence.note) out(`Note           ${licence.note}`);
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'keygen') keygen(rest);
    else if (command === 'issue') issue(rest);
    else if (command === 'inspect') inspect(rest);
    else {
      out(
        'Usage: licence keygen | issue | inspect   (see the header of packages/licensing/src/cli.ts)',
      );
      process.exitCode = command === undefined || command === '--help' ? 0 : 1;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

main();
