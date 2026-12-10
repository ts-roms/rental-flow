import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';

const argon2Async = promisify(argon2);

/** Argon2id, OWASP-recommended minimum: 19 MiB, 2 passes, 1 lane. */
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1 } as const;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

/** Upper bounds accepted from a stored hash, so a corrupted row cannot exhaust memory. */
const MAX_MEMORY_KIB = 262_144;
const MAX_PASSES = 10;

const b64 = (buffer: Buffer): string => buffer.toString('base64').replace(/=+$/, '');

interface ParsedHash {
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

/** Parses the standard PHC string: $argon2id$v=19$m=..,t=..,p=..$salt$hash */
function parse(encoded: string): ParsedHash | undefined {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(encoded);
  if (!match) return undefined;
  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  if (memory < 8 || memory > MAX_MEMORY_KIB || passes < 1 || passes > MAX_PASSES) return undefined;
  if (parallelism < 1 || parallelism > 16) return undefined;
  return {
    memory,
    passes,
    parallelism,
    salt: Buffer.from(match[4]!, 'base64'),
    hash: Buffer.from(match[5]!, 'base64'),
  };
}

@Injectable()
export class PasswordService {
  /** A valid hash of a random value, used to spend equal time on unknown accounts. */
  private readonly decoy = this.hash(randomBytes(24).toString('base64'));

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const derived = await argon2Async('argon2id', {
      message: Buffer.from(password, 'utf8'),
      nonce: salt,
      tagLength: HASH_BYTES,
      ...PARAMS,
    });
    return `$argon2id$v=19$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${b64(salt)}$${b64(derived)}`;
  }

  async verify(password: string, encoded: string): Promise<boolean> {
    const parsed = parse(encoded);
    if (!parsed) return false;
    const derived = await argon2Async('argon2id', {
      message: Buffer.from(password, 'utf8'),
      nonce: parsed.salt,
      tagLength: parsed.hash.length,
      memory: parsed.memory,
      passes: parsed.passes,
      parallelism: parsed.parallelism,
    });
    return derived.length === parsed.hash.length && timingSafeEqual(derived, parsed.hash);
  }

  /**
   * Does the work of a verification without a real account, so that "no such
   * user" takes as long as "wrong password" and cannot be told apart by timing.
   */
  async verifyDecoy(password: string): Promise<void> {
    await this.verify(password, await this.decoy);
  }
}
