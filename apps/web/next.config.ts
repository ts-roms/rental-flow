import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// One .env at the workspace root serves every app. Variables already present
// in the environment take precedence over the file.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Do not write generated agent instruction files into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // @rentflow/ui ships TypeScript source and is compiled by Next.
  transpilePackages: ['@rentflow/ui'],
  // Container images set NEXT_OUTPUT=standalone for a minimal runtime bundle.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
};

export default nextConfig;
