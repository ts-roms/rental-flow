import { createPublicKey, verify } from 'node:crypto';
import { LICENCE_PREFIX, MAX_LICENCE_LENGTH, parsePayload, type Licence } from './format.js';

export type LicenceRejection =
  /** Not a RentFlow licence file at all. */
  | 'MALFORMED'
  /** Signed by a key this build does not trust. */
  | 'UNKNOWN_KEY'
  /** The contents do not match the signature: altered, or signed by someone else. */
  | 'BAD_SIGNATURE'
  /** Properly signed, but the contents are not a licence this build understands. */
  | 'INVALID_PAYLOAD';

export type VerifyResult =
  { ok: true; licence: Licence } | { ok: false; reason: LicenceRejection; message: string };

const reject = (reason: LicenceRejection, message: string): VerifyResult => ({
  ok: false,
  reason,
  message,
});

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Removes the line breaks and spaces that email and editors add to a pasted file. */
export function normaliseLicenceText(input: string): string {
  return input.replace(/\s+/g, '');
}

/**
 * Verifies a licence file against the trusted public keys.
 *
 * The order matters: nothing inside the payload is acted on until the
 * signature has been checked, except the key id, which only selects which
 * trusted key to check with. Expiry is not judged here - see `evaluateLicence`.
 */
export function verifyLicence(input: string, keys: Readonly<Record<string, string>>): VerifyResult {
  if (typeof input !== 'string' || input.length > MAX_LICENCE_LENGTH * 2) {
    return reject('MALFORMED', 'This is not a RentFlow licence file.');
  }
  const token = normaliseLicenceText(input);
  const parts = token.split('.');
  if (
    token.length > MAX_LICENCE_LENGTH ||
    parts.length !== 3 ||
    parts[0] !== LICENCE_PREFIX ||
    !BASE64URL.test(parts[1]!) ||
    !BASE64URL.test(parts[2]!)
  ) {
    return reject('MALFORMED', 'This is not a RentFlow licence file.');
  }
  const [prefix, body, signature] = parts as [string, string, string];

  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return reject('MALFORMED', 'This is not a RentFlow licence file.');
  }
  const keyId =
    typeof raw === 'object' && raw !== null ? (raw as { kid?: unknown }).kid : undefined;
  const publicKey =
    typeof keyId === 'string' && Object.hasOwn(keys, keyId) ? keys[keyId] : undefined;
  if (!publicKey) {
    return reject(
      'UNKNOWN_KEY',
      'This licence was signed with a key this installation does not accept.',
    );
  }

  let valid: boolean;
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKey, 'base64'),
      format: 'der',
      type: 'spki',
    });
    valid = verify(
      null,
      Buffer.from(`${prefix}.${body}`, 'ascii'),
      key,
      Buffer.from(signature, 'base64url'),
    );
  } catch {
    valid = false;
  }
  if (!valid) {
    return reject(
      'BAD_SIGNATURE',
      'The licence file has been altered or is incomplete. Use the file exactly as it was sent.',
    );
  }

  const licence = parsePayload(raw);
  if (typeof licence === 'string') return reject('INVALID_PAYLOAD', licence);
  return { ok: true, licence };
}
