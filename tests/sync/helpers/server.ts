/**
 * A Postgres in this process (PGlite) set up like Supabase: the `anon` and `authenticated` roles, an `auth` schema
 * with `users` and `uid()`, and the real migrations from supabase/migrations applied on top. Tests act as a user
 * with `server.as(userId)`, which runs every statement as the `authenticated` role with that user's id, exactly
 * what row-level security sees on Supabase.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';

const BOOTSTRAP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  -- Supabase grants new public tables to the API roles; row-level security is what protects them.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export type Row = Record<string, unknown>;

/** Statements run as one user (or anonymously) with that identity visible to row-level security. */
export class Connection {
  constructor(
    private readonly pg: PGlite,
    private readonly role: 'authenticated' | 'anon' | 'service_role',
    private readonly userId: string | null,
  ) {}

  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.pg.transaction(async (tx) => {
      await tx.exec(`set local role ${this.role}`);
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [this.userId ?? '']);
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** Runs several statements in one transaction as this identity. */
  async batch<T>(fn: (q: (sql: string, params?: unknown[]) => Promise<Row[]>) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      await tx.exec(`set local role ${this.role}`);
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [this.userId ?? '']);
      return fn(async (sql, params = []) => (await tx.query<Row>(sql, params)).rows);
    });
  }
}

export class TestServer {
  private constructor(readonly pg: PGlite) {}

  static async create(): Promise<TestServer> {
    const pg = new PGlite();
    await pg.exec(BOOTSTRAP);
    const dir = join(process.cwd(), 'supabase', 'migrations');
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      await pg.exec(readFileSync(join(dir, file), 'utf8'));
    }
    return new TestServer(pg);
  }

  async addUser(email = 'someone@example.com'): Promise<string> {
    const { rows } = await this.pg.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [
      email,
    ]);
    return rows[0].id;
  }

  as(userId: string): Connection {
    return new Connection(this.pg, 'authenticated', userId);
  }

  anonymous(): Connection {
    return new Connection(this.pg, 'anon', null);
  }

  /** The key only Edge Functions hold: it bypasses row-level security. */
  service(): Connection {
    return new Connection(this.pg, 'service_role', null);
  }

  /** Superuser access, for setting up and inspecting what row-level security hides. */
  async admin<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(sql, params)).rows;
  }

  close(): Promise<void> {
    return this.pg.close();
  }
}
