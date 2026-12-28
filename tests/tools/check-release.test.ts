import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { checkRelease, type ReleaseInputs } from '../../tools/check-release';

const VALID: ReleaseInputs = {
  packageJson: { version: '1.0.0' },
  appJson: {
    expo: {
      version: '1.0.0',
      ios: { buildNumber: '1' },
      android: { package: 'dev.brainrot.app', versionCode: 1 },
    },
  },
  easJson: {
    build: { production: { android: { buildType: 'apk' } } },
  },
  moduleGradle: "version = '1.0.0'\nversionName \"1.0.0\"",
  gitignore: '.env\n*.keystore\n*.jks\n*.apk\n',
};

describe('checkRelease', () => {
  test('passes for a valid aligned release configuration', () => {
    assert.deepEqual(checkRelease(VALID), []);
  });

  test('catches version drift between package.json, app.json, and native gradle module', () => {
    const issues = checkRelease({
      ...VALID,
      appJson: { expo: { ...VALID.appJson.expo, version: '0.9.0' } },
      moduleGradle: "version = '0.1.0'\nversionName \"0.1.0\"",
    });
    assert.equal(issues.length, 2);
  });

  test('catches missing android versionCode, wrong EAS buildType, and missing gitignore patterns', () => {
    const issues = checkRelease({
      ...VALID,
      appJson: { expo: { version: '1.0.0', ios: { buildNumber: '0' }, android: { package: 'dev.brainrot.app' } } },
      easJson: { build: { production: { android: { buildType: 'app-bundle' } } } },
      gitignore: '.env\n',
    });
    assert.ok(issues.some((i) => i.includes('versionCode')));
    assert.ok(issues.some((i) => i.includes('buildNumber')));
    assert.ok(issues.some((i) => i.includes('buildType')));
    assert.ok(issues.some((i) => i.includes('*.keystore')));
  });
});
