/**
 * A small world for sync tests: one account server, and phones that run the app's real services on real local
 * databases. An Android phone can observe apps; an iPhone cannot.
 */
import { at, dayStart, harness, HOUR, MIN, typicalDay, type Harness } from '../../../src/services/__tests__/testing';
import { ingest } from '../../../src/services/ingest';
import { confirmCode } from '../../../src/services/account';
import { syncNow } from '../../../src/services/sync';
import type { PlanRequest } from '../../../src/domain/coaching/plan-schema';
import { PlanError } from '../../../src/services/planError';
import type { AccountPort, AccountSession, Deps } from '../../../src/services/types';
import { SyncError, type Remote } from '../../../src/sync/types';
import { FlakyRemote, PgRemote } from './pgRemote';
import { TestServer } from './server';

export { at, dayStart, HOUR, MIN };

export const CODE = '123456';

/** The account as a phone sees it: emailed codes (always `CODE` here), a session, and a connection. */
export class FakeAccount implements AccountPort {
  readonly configured = true;
  signedInAs: AccountSession | null = null;
  remoteOverride: ((inner: PgRemote) => Remote) | null = null;
  signOuts = 0;
  deletions = 0;
  lastRemote: PgRemote | null = null;
  /** What the plan writer answers; unset, it is unavailable. */
  planWriter: ((request: PlanRequest) => Promise<unknown>) | null = null;
  planRequests: PlanRequest[] = [];

  constructor(private readonly world: World) {}

  async generatePlan(request: PlanRequest): Promise<unknown> {
    this.planRequests.push(request);
    if (!this.planWriter) throw new PlanError('provider_unavailable');
    return this.planWriter(request);
  }

  async session() {
    return this.signedInAs;
  }

  async sendCode() {}

  async verifyCode(email: string, code: string): Promise<AccountSession> {
    if (code !== CODE) throw new SyncError('auth', 'That code did not work.');
    const userId = await this.world.userFor(email);
    this.signedInAs = { userId, email };
    return this.signedInAs;
  }

  async signOut() {
    this.signOuts += 1;
    this.signedInAs = null;
  }

  async deleteAccount() {
    if (!this.signedInAs) throw new SyncError('auth', 'Signed out.');
    this.deletions += 1;
    await this.world.server.admin('delete from auth.users where id = $1', [this.signedInAs.userId]);
  }

  async remote(): Promise<Remote | null> {
    if (!this.signedInAs) return null;
    // Like Supabase's session check: a deleted user's token is rejected with "user not found".
    const exists = await this.world.server.admin('select 1 from auth.users where id = $1', [this.signedInAs.userId]);
    if (exists.length === 0) throw new SyncError('account-gone', 'The account no longer exists.');
    const inner = new PgRemote(this.world.server, this.signedInAs.userId);
    this.lastRemote = inner;
    return this.remoteOverride ? this.remoteOverride(inner) : inner;
  }
}

export type Phone = {
  h: Harness;
  deps: Deps;
  account: FakeAccount;
  kind: 'android' | 'ios';
};

export class World {
  private readonly users = new Map<string, string>();

  private constructor(readonly server: TestServer) {}

  static async create(): Promise<World> {
    return new World(await TestServer.create());
  }

  close() {
    return this.server.close();
  }

  async userFor(email: string): Promise<string> {
    let id = this.users.get(email);
    if (!id) {
      id = await this.server.addUser(email);
      this.users.set(email, id);
    }
    return id;
  }

  /** An Android phone that has been tracking since `startAt`. */
  async android(startAt: number): Promise<Phone> {
    const h = await harness(startAt);
    const account = new FakeAccount(this);
    return {
      h,
      kind: 'android',
      account,
      deps: { ...h.deps, account, device: { platform: 'android', name: 'Android phone' } },
    };
  }

  /** An iPhone: it cannot observe other apps. */
  async iphone(startAt: number): Promise<Phone> {
    const h = await harness(startAt, { tracking: false });
    const account = new FakeAccount(this);
    return {
      h,
      kind: 'ios',
      account,
      deps: { ...h.deps, account, device: { platform: 'ios', name: 'iPhone' } },
    };
  }

  /** Counts rows on the server for one user. */
  async rows(table: string, email: string): Promise<number> {
    const userId = await this.userFor(email);
    const result = await this.server.admin<{ n: string }>(
      `select count(*) as n from public.${table} where user_id = $1`,
      [userId],
    );
    return Number(result[0].n);
  }
}

/** Signs a phone in with the emailed code, which links it and runs the first sync. */
export async function signIn(phone: Phone, email = 'me@example.com') {
  const result = await confirmCode(phone.deps, email, CODE);
  if (!result.ok) throw new Error(`could not sign in: ${result.reason}`);
  return result.outcome;
}

export const sync = (phone: Phone) => syncNow(phone.deps);

/** Runs Android's days of use through the real ingestion, one day at a time like a phone that is opened daily. */
export async function runAndroidDays(phone: Phone, firstDay: number, lastDay: number) {
  for (let day = firstDay; day <= lastDay; day++) {
    phone.h.source.add(...typicalDay(dayStart(day)));
    phone.h.clock.now = dayStart(day) + 23 * HOUR + 45 * MIN;
    await ingest(phone.deps);
  }
}

export { FlakyRemote };
