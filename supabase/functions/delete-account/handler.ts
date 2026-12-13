/**
 * The logic of `delete-account`, free of Deno and Supabase imports so it can be tested in Node.
 *
 * A signed-in user asks to delete their own account. The caller's token is checked against the auth server first,
 * and only that user is deleted: the id comes from the verified token, never from the request. Deleting the auth
 * user removes every row stored for them (each table references `auth.users` with `on delete cascade`).
 */
export type DeleteDeps = {
  /** The user a bearer token belongs to, or null when the token is missing, invalid, or the user is gone. */
  verifyUser(token: string): Promise<{ id: string } | null>;
  /** Deletes the auth user. */
  deleteUser(id: string): Promise<{ error: { message: string } | null }>;
};

const HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });

export async function handleDeleteAccount(request: Request, deps: DeleteDeps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) return reply(401, { error: 'missing_token' });

  const user = await deps.verifyUser(token).catch(() => null);
  if (!user) return reply(401, { error: 'invalid_token' });

  const { error } = await deps.deleteUser(user.id);
  if (error) return reply(500, { error: 'delete_failed' });
  return reply(200, { deleted: true });
}
