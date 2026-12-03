/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { AppError } from '../src/domain/errors';
import { migrateLocal, SqlDb, SqlValue } from '../src/data/sql';
import { backoffDelay, Outbox, OutboxCommand, Sender } from '../src/sync/outbox';
import { readCache, writeCache, clearCache } from '../src/data/cache';

function nodeDb(file: string): SqlDb {
  const raw = new DatabaseSync(file);
  const execute = async (sql: string, params: SqlValue[] = []) => {
    const stmt = raw.prepare(sql);
    if (/^\s*(select|with)/i.test(sql)) {
      return { rows: stmt.all(...params) as Record<string, unknown>[] };
    }
    stmt.run(...params);
    return { rows: [] };
  };
  return {
    execute,
    transaction: async fn => {
      raw.exec('begin');
      try {
        await fn({ execute });
        raw.exec('commit');
      } catch (e) {
        raw.exec('rollback');
        throw e;
      }
    },
  };
}

const USER = 'user-1';
const expense = (title: string): OutboxCommand => ({
  operation: 'create_expense',
  payload: {
    group_id: 'g1',
    title,
    notes: null,
    amount_minor: '100',
    currency: 'PKR',
    paid_by: USER,
    expense_date: '2026-12-03',
    splits: [{ user_id: USER, share_minor: '100' }],
  },
});

let ids = 0;
const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;

async function setup(send: Sender, file = ':memory:', clock = { t: 1_000 }) {
  const db = nodeDb(file);
  await migrateLocal(db);
  const synced: string[] = [];
  const outbox = new Outbox({
    db,
    send,
    newId,
    now: () => clock.t,
    random: () => 1,
    onSynced: i => synced.push(i.id),
  });
  return { db, outbox, synced, clock };
}

describe('outbox', () => {
  it('persists before sending and survives an app restart', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'esplit-')), 'db.sqlite');
    const offline: Sender = async () => {
      throw new TypeError('Network request failed');
    };
    const first = await setup(offline, file);
    const item = await first.outbox.enqueue(USER, expense('Taxi'));
    await first.outbox.drain(USER);
    expect((await first.outbox.list(USER))[0]).toMatchObject({ status: 'pending', attempt_count: 1 });

    // "Restart": a new Outbox on the same file, now online.
    const calls: string[] = [];
    const second = await setup(async (_c, key) => {
      calls.push(key);
    }, file, { t: 10_000_000 });
    await second.outbox.drain(USER);
    expect(calls).toEqual([item.idempotency_key]);
    expect(await second.outbox.list(USER)).toEqual([]);
    expect(second.synced).toEqual([item.id]);
  });

  it('reuses the same idempotency key for every retry and syncs once', async () => {
    const keys: string[] = [];
    let fail = 2;
    const { outbox, clock } = await setup(async (_c, key) => {
      keys.push(key);
      if (fail-- > 0) {
        throw new TypeError('Network request failed');
      }
    });
    await outbox.enqueue(USER, expense('Lunch'));
    for (let i = 0; i < 3; i++) {
      await outbox.drain(USER);
      clock.t += 10 * 60_000;
    }
    await outbox.drain(USER);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(await outbox.list(USER)).toEqual([]);
  });

  it('waits for backoff before retrying', async () => {
    let calls = 0;
    const { outbox, clock } = await setup(async () => {
      calls++;
      throw new TypeError('Network request failed');
    });
    await outbox.enqueue(USER, expense('A'));
    await outbox.drain(USER);
    await outbox.drain(USER); // too early
    expect(calls).toBe(1);
    clock.t += backoffDelay(1, () => 1);
    await outbox.drain(USER);
    expect(calls).toBe(2);
  });

  it('marks permanent failures failed and keeps the user data', async () => {
    const { outbox } = await setup(async () => {
      throw new AppError('INVALID_PARTICIPANT');
    });
    await outbox.enqueue(USER, expense('Dinner'));
    await outbox.drain(USER);
    const [item] = await outbox.list(USER);
    expect(item.status).toBe('failed');
    expect(item.last_error_code).toBe('INVALID_PARTICIPANT');
    expect(item.payload).toMatchObject({ title: 'Dinner', amount_minor: '100' });
    await outbox.drain(USER); // never retried automatically
    expect((await outbox.list(USER))[0].attempt_count).toBe(1);
  });

  it('retry() re-queues a failed item; discard() removes it', async () => {
    let ok = false;
    const { outbox } = await setup(async () => {
      if (!ok) {
        throw new AppError('NOT_GROUP_MEMBER');
      }
    });
    const a = await outbox.enqueue(USER, expense('A'));
    const b = await outbox.enqueue(USER, expense('B'));
    await outbox.drain(USER);
    expect((await outbox.list(USER)).map(i => i.status)).toEqual(['failed', 'failed']);
    ok = true;
    await outbox.retry(a.id);
    await outbox.drain(USER);
    expect((await outbox.list(USER)).map(i => i.id)).toEqual([b.id]);
    await outbox.discard(b.id);
    expect(await outbox.list(USER)).toEqual([]);
  });

  it('sends in creation order and a backing-off item holds later ones', async () => {
    const sent: string[] = [];
    let failFirst = true;
    const { outbox, clock } = await setup(async c => {
      const title = c.operation === 'create_expense' ? c.payload.title : '';
      if (title === 'first' && failFirst) {
        failFirst = false;
        throw new TypeError('Network request failed');
      }
      sent.push(title);
    });
    await outbox.enqueue(USER, expense('first'));
    clock.t += 1;
    await outbox.enqueue(USER, expense('second'));
    await outbox.drain(USER);
    expect(sent).toEqual([]);
    clock.t += 10 * 60_000;
    await outbox.drain(USER);
    expect(sent).toEqual(['first', 'second']);
  });

  it('concurrent drains do not double-send', async () => {
    let calls = 0;
    const { outbox } = await setup(async () => {
      calls++;
      await new Promise<void>(r => setTimeout(r, 5));
    });
    await outbox.enqueue(USER, expense('once'));
    await Promise.all([outbox.drain(USER), outbox.drain(USER), outbox.drain(USER)]);
    expect(calls).toBe(1);
  });

  it('isolates accounts: one user never sends or sees another user\'s queue', async () => {
    const sentBy: string[] = [];
    const { outbox } = await setup(async c => {
      sentBy.push(c.payload.group_id);
    });
    await outbox.enqueue('other-user', expense('theirs'));
    await outbox.drain(USER);
    expect(sentBy).toEqual([]);
    expect(await outbox.list(USER)).toEqual([]);
    expect(await outbox.list('other-user')).toHaveLength(1);
  });

  it('backoff grows exponentially with jitter and is capped', () => {
    expect(backoffDelay(1, () => 1)).toBe(2_000);
    expect(backoffDelay(3, () => 1)).toBe(8_000);
    expect(backoffDelay(1, () => 0)).toBe(1_000);
    expect(backoffDelay(50, () => 1)).toBe(300_000);
  });
});

describe('cache', () => {
  it('is scoped per account and cleared on sign-out', async () => {
    const db = nodeDb(':memory:');
    await migrateLocal(db);
    await writeCache(db, 'u1', 'groups', [{ id: 'g' }]);
    await writeCache(db, 'u2', 'groups', [{ id: 'other' }]);
    expect(await readCache(db, 'u1', 'groups')).toEqual([{ id: 'g' }]);
    await clearCache(db, 'u1');
    expect(await readCache(db, 'u1', 'groups')).toBeNull();
    expect(await readCache(db, 'u2', 'groups')).toEqual([{ id: 'other' }]);
  });
});
