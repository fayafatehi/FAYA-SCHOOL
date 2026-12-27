/**
 * N3a: the release guard that src/lib/api-client.ts (resolveApiBaseUrl)
 * already performs at request time, performed once more when Expo evaluates
 * this file — a wrongly configured RELEASE build is refused before it ever
 * reaches a family's phone. The runtime check in api-client.ts stays as the
 * second line of defence (a bare Gradle/Xcode build after prebuild does not
 * re-evaluate this file).
 *
 * What counts as a release while the config is evaluated (quoted from the
 * installed Expo 58 code, node_modules/@expo/cli):
 *  - `expo export` — build/src/export/index.js:
 *      loadEnvFiles(projectRoot, { mode: args['--dev'] ? 'development' : 'production' })
 *    and node_modules/@expo/env/build/index.js line 188 sets NODE_ENV from
 *    that mode (`systemEnv.NODE_ENV = mode`) BEFORE the config is evaluated.
 *  - `expo run:android` — build/src/run/android/runAndroidAsync.js:
 *      const isProduction = !['debug', 'debugoptimized'].includes((options.variant ?? 'debug').toLowerCase());
 *      const mode = isProduction ? 'production' : 'development';
 *  - `expo run:ios` — build/src/run/ios/runIosAsync.js:
 *      const mode = (options.configuration ?? 'Debug').includes('Debug') ? 'development' : 'production';
 *  - EAS Build — build/src/utils/nodeEnv.js getConfigEnvMode():
 *      return _env().consumeConfigEnvMode() ?? (_env1.env.EAS_BUILD ? 'production' : 'development');
 *    the EAS_BUILD variable is set on Expo's build servers, so the config is
 *    evaluated there in production mode too (not run by us — see TESTING.md).
 *  - `expo start` — build/src/start/index.js:
 *      mode: !args['--no-dev'] ? 'development' : 'production'
 *    Development keeps http and a local address, and EXPO_PUBLIC_API_URL may
 *    be missing there (the app bundles the localhost default).
 */

module.exports = ({ config }) => {
  const raw = typeof process.env.EXPO_PUBLIC_API_URL === 'string' ? process.env.EXPO_PUBLIC_API_URL.trim() : '';
  const value = raw.replace(/\/+$/, '');
  const isRelease = process.env.NODE_ENV === 'production';

  if (isRelease) {
    if (value.length === 0) {
      throw new Error(
        'FAYA: EXPO_PUBLIC_API_URL is missing — release builds refuse the default http://localhost:3000. Set EXPO_PUBLIC_API_URL to an https:// server address.',
      );
    }
    if (!value.startsWith('https://')) {
      throw new Error(
        `FAYA: release builds refuse a non-https API URL (${value}). Set EXPO_PUBLIC_API_URL to an https:// server address.`,
      );
    }
  }

  // `config` is what Expo read from app.json — the documented way to extend
  // the static config, and what expo-doctor's static-config check looks for.
  // The Arabic launcher names for Arabic phones live in app.json's
  // `locales` (./locales/ar.json) and ride along untouched.
  return { ...config };
};
