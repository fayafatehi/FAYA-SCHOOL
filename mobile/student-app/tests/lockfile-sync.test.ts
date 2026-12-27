/**
 * M1: `npm ci` must work in a fresh checkout without --legacy-peer-deps.
 *
 * Fails on the old code two ways:
 *  - the manifest did not declare the peer packages npm auto-installs
 *    (react-dom, react-native-reanimated, react-native-worklets), and
 *  - the committed package-lock.json was out of sync with the current
 *    dependency graph, so `npm ci` refused with EUSAGE "Missing: ... from
 *    lock file".
 *
 * N3d: the `npm ci --dry-run` half of this suite moved to its own script,
 * `npm run check:install` (scripts/check-install.cjs), because it needs the
 * internet — the tests here only read files and run fully offline.
 */
import { readFileSync } from 'fs';
import * as path from 'path';

const appRoot = path.resolve(__dirname, '..');

const pkg = JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

const AUTO_PEER_PACKAGES = ['react-dom', 'react-native-reanimated', 'react-native-worklets'];

describe('lockfile sync (npm ci must work without --legacy-peer-deps)', () => {
  it('declares the peer packages npm would otherwise auto-install', () => {
    for (const name of AUTO_PEER_PACKAGES) {
      expect(pkg.dependencies[name]).toBeTruthy();
    }
  });

  it('stays on Expo 58', () => {
    expect(pkg.dependencies['expo']).toMatch(/^~?58\./);
    expect(pkg.dependencies['react-native']).toMatch(/^0\.88\./);
  });
});
