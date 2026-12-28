/**
 * Verifies release-readiness invariants before cutting or shipping a build:
 *   - `package.json`, `app.json`, and `modules/brainrot-usage/android/build.gradle` share the same semver version
 *   - `app.json` declares `android.package`, a positive integer `android.versionCode`, and `ios.buildNumber`
 *   - `eas.json` defines an Android APK `production` profile
 *   - `.gitignore` excludes `.env`, `*.keystore`, `*.jks`, and `*.apk`
 *
 *   npm run check:release
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type ReleaseInputs = {
  packageJson: { version?: string };
  appJson: {
    expo?: {
      version?: string;
      ios?: { buildNumber?: string };
      android?: { package?: string; versionCode?: number };
    };
  };
  easJson: {
    build?: {
      production?: { android?: { buildType?: string } };
    };
  };
  moduleGradle: string;
  gitignore: string;
};

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function checkRelease(inputs: ReleaseInputs): string[] {
  const issues: string[] = [];
  const pkgVersion = inputs.packageJson.version ?? '';
  const appVersion = inputs.appJson.expo?.version ?? '';
  const gradleVersion = inputs.moduleGradle.match(/version\s*=\s*['"]([^'"]+)['"]/)?.[1] ?? '';
  const gradleVersionName = inputs.moduleGradle.match(/versionName\s+["']([^"']+)["']/)?.[1] ?? '';

  if (!SEMVER.test(pkgVersion)) issues.push(`package.json version is not valid semver: "${pkgVersion}"`);
  if (appVersion !== pkgVersion) {
    issues.push(`app.json expo.version (${appVersion}) does not match package.json version (${pkgVersion})`);
  }
  if (gradleVersion !== pkgVersion || gradleVersionName !== pkgVersion) {
    issues.push(
      `modules/brainrot-usage/android/build.gradle version (${gradleVersion} / ${gradleVersionName}) does not match ${pkgVersion}`,
    );
  }

  const android = inputs.appJson.expo?.android;
  if (android?.package !== 'dev.brainrot.app') {
    issues.push(`app.json expo.android.package must be "dev.brainrot.app" (found "${android?.package ?? ''}")`);
  }
  if (!Number.isInteger(android?.versionCode) || (android?.versionCode ?? 0) < 1) {
    issues.push(`app.json expo.android.versionCode must be a positive integer (found ${String(android?.versionCode)})`);
  }

  const iosBuild = inputs.appJson.expo?.ios?.buildNumber ?? '';
  if (!/^\d+$/.test(iosBuild) || Number(iosBuild) < 1) {
    issues.push(`app.json expo.ios.buildNumber must be a positive integer string (found "${iosBuild}")`);
  }

  const prodBuildType = inputs.easJson.build?.production?.android?.buildType;
  if (prodBuildType !== 'apk') {
    issues.push(`eas.json build.production.android.buildType must be "apk" (found "${prodBuildType ?? ''}")`);
  }

  const ignored = new Set(inputs.gitignore.split(/\r?\n/).map((line) => line.trim()));
  for (const pattern of ['.env', '*.keystore', '*.jks', '*.apk']) {
    if (!ignored.has(pattern)) issues.push(`.gitignore is missing required secret/artifact pattern: ${pattern}`);
  }

  return issues;
}

if (require.main === module) {
  const root = resolve(__dirname, '..');
  const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
  const issues = checkRelease({
    packageJson: JSON.parse(read('package.json')),
    appJson: JSON.parse(read('app.json')),
    easJson: JSON.parse(read('eas.json')),
    moduleGradle: read('modules/brainrot-usage/android/build.gradle'),
    gitignore: read('.gitignore'),
  });
  if (issues.length > 0) {
    console.error(`Release check failed:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Release config looks clean.');
}
