#!/usr/bin/env node
/**
 * N3d: the install check that used to live inside `npm test`
 * (tests/lockfile-sync.test.ts) — moved here so the offline test suite never
 * needs the internet. Run it with `npm run check:install`.
 *
 * `npm ci --dry-run` resolves the whole graph against the committed
 * package-lock.json without touching node_modules: a lock file out of sync
 * with package.json fails with EUSAGE "Missing: ... from lock file" (the
 * fault M1 repaired). Needs network access to the npm registry.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');

const args = 'ci --dry-run --ignore-scripts --no-audit --no-fund';
console.log(`check:install — npm ${args} (in ${path.basename(appRoot)})`);
const res = spawnSync('npm ' + args, { cwd: appRoot, shell: true, encoding: 'utf8' });
const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;

if (res.status !== 0 || /EUSAGE|Missing: .* from lock file|ERESOLVE/.test(out)) {
  console.error(out.trim());
  console.error(
    'check:install FAILED — the committed package-lock.json is out of sync with package.json, or the registry is unreachable.',
  );
  process.exit(1);
}
console.log('check:install OK — npm ci works against the committed lock file.');
