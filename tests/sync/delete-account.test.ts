/** The delete-account function's decisions: who may delete what, and what happens when something fails. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { handleDeleteAccount, type DeleteDeps } from '../../supabase/functions/delete-account/handler';

const post = (token?: string, method = 'POST') =>
  new Request('https://example.supabase.co/functions/v1/delete-account', {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

function deps(overrides: Partial<DeleteDeps> = {}) {
  const deleted: string[] = [];
  const verified: string[] = [];
  const value: DeleteDeps = {
    async verifyUser(token) {
      verified.push(token);
      return token === 'good' ? { id: 'user-1' } : null;
    },
    async deleteUser(id) {
      deleted.push(id);
      return { error: null };
    },
    ...overrides,
  };
  return { value, deleted, verified };
}

describe('delete-account', () => {
  test('deletes the user the verified token belongs to', async () => {
    const d = deps();
    const response = await handleDeleteAccount(post('good'), d.value);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { deleted: true });
    assert.deepEqual(d.deleted, ['user-1']);
  });

  test('refuses a request without a token, and deletes nothing', async () => {
    const d = deps();
    const response = await handleDeleteAccount(post(), d.value);
    assert.equal(response.status, 401);
    assert.deepEqual(d.deleted, []);
    assert.deepEqual(d.verified, [], 'it did not even ask the auth server');
  });

  test('refuses a token the auth server does not accept (expired, forged, or for a deleted user)', async () => {
    const d = deps();
    const response = await handleDeleteAccount(post('forged'), d.value);
    assert.equal(response.status, 401);
    assert.deepEqual(d.deleted, []);
  });

  test('a failing auth check is a refusal, not a crash', async () => {
    const d = deps({
      async verifyUser() {
        throw new Error('auth server unreachable');
      },
    });
    const response = await handleDeleteAccount(post('good'), d.value);
    assert.equal(response.status, 401);
    assert.deepEqual(d.deleted, []);
  });

  test('only the verified user is ever deleted: an id in the request body is ignored', async () => {
    const d = deps();
    const request = new Request('https://example.supabase.co/functions/v1/delete-account', {
      method: 'POST',
      headers: { Authorization: 'Bearer good', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'someone-else', user_id: 'someone-else' }),
    });
    await handleDeleteAccount(request, d.value);
    assert.deepEqual(d.deleted, ['user-1']);
  });

  test('a deletion that fails is reported, and does not claim success', async () => {
    const d = deps({
      async deleteUser() {
        return { error: { message: 'database error' } };
      },
    });
    const response = await handleDeleteAccount(post('good'), d.value);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'delete_failed' });
  });

  test('only POST is accepted, and preflight requests are answered', async () => {
    const d = deps();
    assert.equal((await handleDeleteAccount(post('good', 'GET'), d.value)).status, 405);
    assert.equal((await handleDeleteAccount(post('good', 'DELETE'), d.value)).status, 405);
    const preflight = await handleDeleteAccount(post(undefined, 'OPTIONS'), d.value);
    assert.equal(preflight.status, 204);
    assert.ok(preflight.headers.get('Access-Control-Allow-Headers')?.includes('authorization'));
    assert.deepEqual(d.deleted, []);
  });

  test('a malformed Authorization header is treated as no token', async () => {
    const d = deps();
    const request = new Request('https://example.supabase.co/functions/v1/delete-account', {
      method: 'POST',
      headers: { Authorization: 'good' },
    });
    assert.equal((await handleDeleteAccount(request, d.value)).status, 401);
  });
});
