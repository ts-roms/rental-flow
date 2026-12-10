// Removes named optional peer dependencies, and everything only they bring in,
// from a `pnpm deploy` output directory.
//
//   node prune-optional-peers.mjs <deploy-dir> <package>... [--dry-run]
//   node prune-optional-peers.mjs /out/api prisma typescript
//
// Why: pnpm installs optional peers when it can. @prisma/client names the
// `prisma` command-line tool and `typescript` as optional peers, which brings
// the CLI, its studio, a local database engine and their dependencies into the
// API and worker images although nothing loads them at run time (migrations
// run from the separate `migrate` image).
//
// How: walk from the application's own dependencies, following every
// dependency a package declares - including optional peers, because some are
// really used (BullMQ loads `ioredis` that way). The only edges not followed
// are optional peers whose name was given on the command line. Whatever the
// walk never reaches is deleted from node_modules/.pnpm. A named package that
// something else requires as an ordinary dependency is reached and kept.
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';

const say = (message) => process.stdout.write(`${message}\n`);
const fail = (message) => process.stderr.write(`${message}\n`);

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [root, ...names] = args.filter((arg) => arg !== '--dry-run');
const dropped = new Set(names);
if (!root || dropped.size === 0 || !existsSync(join(root, 'package.json'))) {
  fail('usage: node prune-optional-peers.mjs <deploy-dir> <package>... [--dry-run]');
  process.exit(2);
}
const store = realpathSync(join(root, 'node_modules', '.pnpm'));

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The directory a dependency of the package at `fromDir` resolves to, as Node would find it. */
function resolveDependency(fromDir, name) {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    if (dir === dirname(dir)) return undefined;
  }
}

function wanted(pkg) {
  const optionalPeers = new Set(
    Object.entries(pkg.peerDependenciesMeta ?? {})
      .filter(([, meta]) => meta?.optional)
      .map(([name]) => name),
  );
  return [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}).filter(
      (name) => !(optionalPeers.has(name) && dropped.has(name)),
    ),
  ];
}

const reached = new Set();
const queue = [realpathSync(root)];
while (queue.length > 0) {
  const dir = queue.pop();
  if (reached.has(dir)) continue;
  reached.add(dir);
  const pkg = readJson(join(dir, 'package.json'));
  for (const name of wanted(pkg)) {
    const target = resolveDependency(dir, name);
    // A missing optional dependency (wrong platform, for example) is normal.
    if (target) queue.push(target);
  }
}

/** Every package directory in the store: .pnpm/<id>/node_modules/<name> or .../@scope/<name>. */
function* storePackages() {
  for (const id of readdirSync(store)) {
    const modules = join(store, id, 'node_modules');
    if (!existsSync(modules) || !statSync(modules).isDirectory()) continue;
    yield { id, modules };
  }
}

function directorySize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    total += entry.isDirectory() ? directorySize(path) : statSync(path).size;
  }
  return total;
}

let removed = 0;
let bytes = 0;
for (const { id, modules } of storePackages()) {
  // An entry is kept when any reached package lives inside it.
  const prefix = modules + sep;
  const inUse = [...reached].some((dir) => dir.startsWith(prefix));
  if (inUse) continue;
  const size = directorySize(join(store, id));
  bytes += size;
  removed += 1;
  say(`${dryRun ? 'would remove' : 'removed'} ${(size / 1e6).toFixed(1).padStart(6)} MB  ${id}`);
  if (!dryRun) rmSync(join(store, id), { recursive: true, force: true });
}
say(
  `${dryRun ? 'Would remove' : 'Removed'} ${removed} packages, ${(bytes / 1e6).toFixed(0)} MB; kept ${reached.size - 1}.`,
);
