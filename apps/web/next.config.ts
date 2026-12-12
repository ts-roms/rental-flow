import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// One .env at the workspace root serves every app. Variables already present
// in the environment take precedence over the file.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/**
 * Sent with every page. A content security policy is not set here: Next's
 * inline scripts need a per-request nonce, which is not built yet.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // The app is never shown inside another site's frame.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The assistant listens for spoken questions, so this site (and no embedded frame) may ask for the microphone.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=()' },
  // Only meaningful over HTTPS; browsers ignore it on plain HTTP.
  ...(process.env.APP_URL?.startsWith('https://')
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  headers: () => Promise.resolve([{ source: '/:path*', headers: securityHeaders }]),
  // Do not write generated agent instruction files into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // @rentflow/ui ships TypeScript source and is compiled by Next.
  transpilePackages: ['@rentflow/ui', '@rentflow/voice-react'],
  // Container images set NEXT_OUTPUT=standalone for a minimal runtime bundle.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
};

export default nextConfig;
