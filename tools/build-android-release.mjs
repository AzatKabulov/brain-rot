/**
 * Builds a signed Android release APK locally without committing any keystore or editing generated `android/` files.
 *
 * Prerequisites:
 *   1. JDK 17+ (`JAVA_HOME`) and Android SDK (`ANDROID_HOME`).
 *   2. A keystore stored OUTSIDE this repository (keep a backup in a password manager / encrypted drive):
 *        keytool -genkeypair -v -storetype PKCS12 -keystore ../brainrot-release.keystore \
 *          -alias brainrot -keyalg RSA -keysize 2048 -validity 10000
 *   3. Set environment variables:
 *        BRAINROT_UPLOAD_STORE_FILE=/absolute/path/to/brainrot-release.keystore
 *        BRAINROT_UPLOAD_STORE_PASSWORD=...
 *        BRAINROT_UPLOAD_KEY_ALIAS=brainrot
 *        BRAINROT_UPLOAD_KEY_PASSWORD=...
 *
 * Usage:
 *   npm run build:android:release
 *   BRAINROT_SKIP_PREBUILD=1 npm run build:android:release   # reuse existing android/ folder
 */
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
const REQUIRED = [
  'BRAINROT_UPLOAD_STORE_FILE',
  'BRAINROT_UPLOAD_STORE_PASSWORD',
  'BRAINROT_UPLOAD_KEY_ALIAS',
  'BRAINROT_UPLOAD_KEY_PASSWORD',
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length > 0) {
  fail(
    [
      `Missing signing environment variables: ${missing.join(', ')}`,
      '',
      'Generate a keystore OUTSIDE this repository:',
      '  keytool -genkeypair -v -storetype PKCS12 -keystore ../brainrot-release.keystore -alias brainrot -keyalg RSA -keysize 2048 -validity 10000',
      '',
      'Then set BRAINROT_UPLOAD_STORE_FILE, BRAINROT_UPLOAD_STORE_PASSWORD, BRAINROT_UPLOAD_KEY_ALIAS, and BRAINROT_UPLOAD_KEY_PASSWORD.',
    ].join('\n'),
  );
}

const storeFile = resolve(process.env.BRAINROT_UPLOAD_STORE_FILE);
if (!existsSync(storeFile)) {
  fail(`Keystore file does not exist: ${storeFile}`);
}
const rel = relative(ROOT, storeFile);
if (!rel.startsWith('..') && !rel.startsWith('/')) {
  fail(`Refusing to sign with a keystore inside the repository (${rel}). Move it outside the repo first.`);
}

if (process.env.BRAINROT_SKIP_PREBUILD !== '1') {
  console.log('Running expo prebuild --platform android --clean…');
  run('npx', ['expo', 'prebuild', '--platform', 'android', '--clean'], ROOT);
}

const androidDir = resolve(ROOT, 'android');
const initScript = resolve(ROOT, 'tools/android-release-signing.init.gradle');
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const arch = process.env.BRAINROT_ANDROID_ARCH;
const gradleArgs = [
  'assembleRelease',
  '--init-script',
  initScript,
  `-Pandroid.injected.signing.store.file=${storeFile}`,
  `-Pandroid.injected.signing.store.password=${process.env.BRAINROT_UPLOAD_STORE_PASSWORD}`,
  `-Pandroid.injected.signing.key.alias=${process.env.BRAINROT_UPLOAD_KEY_ALIAS}`,
  `-Pandroid.injected.signing.key.password=${process.env.BRAINROT_UPLOAD_KEY_PASSWORD}`,
  ...(arch ? [`-PreactNativeArchitectures=${arch}`] : []),
  '--max-workers=2',
];

console.log('Building signed release APK via Gradle…');
run(gradlew, gradleArgs, androidDir);

const apk = resolve(androidDir, 'app/build/outputs/apk/release/app-release.apk');
if (!existsSync(apk)) fail(`Expected APK was not produced at ${apk}`);
console.log(`\nSigned release APK ready:\n  ${apk}`);
