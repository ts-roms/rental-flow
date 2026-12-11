/**
 * DEVELOPMENT AND TESTS ONLY - NOT A SECRET, NOT FOR CUSTOMERS.
 *
 * The private half of the `dev-only` key pair, committed on purpose so tests
 * and local development can sign licences. Licences signed with it are refused
 * by any process whose NODE_ENV is staging or production (see keys.ts).
 *
 * Never sign a customer's licence with this key, and never put a real signing
 * key in this file or anywhere else in the repository.
 */
export const DEV_PRIVATE_KEY = [
  '-----BEGIN PRIVATE KEY-----',
  'MC4CAQAwBQYDK2VwBCIEIBUVvfU6vhiYGQGL3g8jVg/7O9K5O/6vNvNSf5A404lh',
  '-----END PRIVATE KEY-----',
].join('\n');
