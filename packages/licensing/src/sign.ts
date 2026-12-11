import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { LICENCE_PREFIX, parsePayload, type LicencePayload } from './format.js';

/**
 * Signs a licence. For the supplier's issuing tool and for tests; the
 * application itself only ever verifies.
 *
 * `privateKeyPem` is a PKCS#8 PEM Ed25519 key. Throws when the payload is not
 * a well-formed licence, so a broken one is never handed to a customer.
 */
export function signLicence(payload: LicencePayload, privateKeyPem: string): string {
  const problem = parsePayload(payload);
  if (typeof problem === 'string') throw new Error(problem);
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The signing key must be Ed25519.');
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signed = `${LICENCE_PREFIX}.${body}`;
  const signature = sign(null, Buffer.from(signed, 'ascii'), key).toString('base64url');
  return `${signed}.${signature}`;
}

/** A new signing key pair. The public half is in the form keys.ts expects. */
export function generateSigningKeyPair(): { publicKey: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

/** The public half of a private key, in the form keys.ts expects. */
export function publicKeyOf(privateKeyPem: string): string {
  return createPublicKey(createPrivateKey(privateKeyPem))
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
}
