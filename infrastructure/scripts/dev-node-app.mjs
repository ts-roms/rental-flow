// Development runner for the Node apps (api, worker).
// Run from an app directory: compiles once, then keeps `tsc --watch` and
// `node --watch dist/main.js` running together. Cross-platform; no shell.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(join(process.cwd(), 'package.json'));
const tsc = require.resolve('typescript/bin/tsc');
const tscArgs = [tsc, '-p', 'tsconfig.build.json'];

const first = spawnSync(process.execPath, tscArgs, { stdio: 'inherit' });
if (first.status !== 0) process.exit(first.status ?? 1);

const children = [
  spawn(process.execPath, [...tscArgs, '--watch', '--preserveWatchOutput'], { stdio: 'inherit' }),
  spawn(process.execPath, ['--watch', '--enable-source-maps', 'dist/main.js'], {
    stdio: 'inherit',
  }),
];

function stop(code) {
  for (const child of children) child.kill();
  process.exit(code);
}

for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
