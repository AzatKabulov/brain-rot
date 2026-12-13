/** The bundle scanner catches real secrets and does not cry wolf at the text compiled bundles happen to contain. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';

import { scanBundle } from '../../tools/check-bundle';

const dirs: string[] = [];
function bundleWith(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'entry.hbc'), text, 'latin1');
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('scanBundle', () => {
  test('finds a Groq key, the Groq setting name, and a Supabase secret key', () => {
    assert.equal(scanBundle(bundleWith('x="gsk_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3"')).length, 1);
    assert.equal(scanBundle(bundleWith('process.env.GROQ_API_KEY')).length, 1);
    assert.equal(scanBundle(bundleWith('key=sb_secret_' + 'Zx9Qw8Er7Ty6Ui5Op4As3Df2')).length, 1);
    assert.equal(scanBundle(bundleWith('SUPABASE_SERVICE_ROLE_KEY')).length, 1);
  });

  test('finds a service-role token embedded as JSON', () => {
    assert.equal(scanBundle(bundleWith('{"role":"service_role","iss":"supabase"}')).length, 1);
  });

  test('is quiet about the publishable key, the library text next to other strings, and ordinary code', () => {
    assert.deepEqual(scanBundle(bundleWith('sb_publishable_' + 'AbCdEfGhIjKlMnOpQrStUv')), []);
    assert.deepEqual(scanBundle(bundleWith('ListVectorsb_secret__internal_expo_router_zoom_transition_screen_id')), []);
    assert.deepEqual(scanBundle(bundleWith('function a(){return "https://api.groq.com"}')), []);
  });
});
