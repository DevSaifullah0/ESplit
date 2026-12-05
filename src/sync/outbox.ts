// Durable outbox for offline-capable writes (create expense, record settlement).
// Every command is persisted before any network call and retried with the
// same idempotency key until the server acknowledges or permanently rejects it.
import { ErrorCode, toAppError } from '../domain/errors';
import type { Row, SqlDb } from '../data/sql';

export type ExpensePayload = {
  group_id: string;
  title: string;
  notes: string | null;
  amount_minor: string; // decimal string; JSON cannot hold bigint
  currency: string;
  paid_by: string;
  expense_date: string; // YYYY-MM-DD
  splits: { user_id: string; share_minor: string }[];
  /** Added later: absent in commands queued by older versions. */
  category?: string | null;
  receipt_path?: string | null;
};

export type SettlementPayload = {
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount_minor: string;
  currency: string;
  settled_at: string; // ISO timestamp
};

export type OutboxCommand =
  | { operation: 'create_expense'; payload: ExpensePayload }
  | { operation: 'record_settlement'; payload: SettlementPayload };

export type OutboxItem = OutboxCommand & {
  id: string;
  user_id: string;
  group_id: string;
  idempotency_key: string;
  created_at: number;
  attempt_count: number;
  next_attempt_at: number;
  last_error: string | null;
  last_error_code: ErrorCode | null;
  status: 'pending' | 'failed';
};

/** Sends one command to the server. Must throw on failure. */
export type Sender = (cmd: OutboxCommand, idempotencyKey: string) => Promise<unknown>;

export type OutboxDeps = {
  db: SqlDb;
  send: Sender;
  newId: () => string;
  now?: () => number;
  random?: () => number;
  onSynced?: (item: OutboxItem) => void;
};

const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 5 * 60_000;

/** Exponential backoff with jitter (50–100% of the exponential delay). */
export function backoffDelay(attempt: number, random: () => number): number {
  const exp = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1));
  return Math.round(exp * (0.5 + random() * 0.5));
}

function fromRow(r: Row): OutboxItem {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    group_id: String(r.group_id),
    operation: r.operation as OutboxItem['operation'],
    payload: JSON.parse(String(r.payload_json)),
    idempotency_key: String(r.idempotency_key),
    created_at: Number(r.created_at),
    attempt_count: Number(r.attempt_count),
    next_attempt_at: Number(r.next_attempt_at),
    last_error: r.last_error == null ? null : String(r.last_error),
    last_error_code: r.last_error_code == null ? null : (String(r.last_error_code) as ErrorCode),
    status: r.status as OutboxItem['status'],
  } as OutboxItem;
}

export class Outbox {
  private listeners = new Set<() => void>();
  private draining: Promise<void> | null = null;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly deps: OutboxDeps) {
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach(fn => fn());
  }

  /** Persists a command. The returned item id is also the idempotency key and entity id. */
  async enqueue(userId: string, cmd: OutboxCommand): Promise<OutboxItem> {
    const id = this.deps.newId();
    const t = this.now();
    await this.deps.db.execute(
      `insert into outbox (id, user_id, group_id, operation, entity_id, idempotency_key,
                           payload_json, created_at, attempt_count, next_attempt_at, status)
       values (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending')`,
      [id, userId, cmd.payload.group_id, cmd.operation, id, id, JSON.stringify(cmd.payload), t, t],
    );
    this.emit();
    const item = await this.get(id);
    if (!item) {
      throw new Error('Outbox insert failed');
    }
    return item;
  }

  async get(id: string): Promise<OutboxItem | null> {
    const { rows } = await this.deps.db.execute('select * from outbox where id = ?', [id]);
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async list(userId: string, groupId?: string): Promise<OutboxItem[]> {
    const { rows } = groupId
      ? await this.deps.db.execute(
          'select * from outbox where user_id = ? and group_id = ? order by created_at, id',
          [userId, groupId],
        )
      : await this.deps.db.execute('select * from outbox where user_id = ? order by created_at, id', [userId]);
    return rows.map(fromRow);
  }

  /** Makes a failed (or backing-off) item eligible immediately. */
  async retry(id: string): Promise<void> {
    await this.deps.db.execute(
      `update outbox set status = 'pending', next_attempt_at = ?, last_error = null, last_error_code = null
       where id = ?`,
      [this.now(), id],
    );
    this.emit();
  }

  /** Removes an item the user chose to discard. */
  async discard(id: string): Promise<void> {
    await this.deps.db.execute('delete from outbox where id = ?', [id]);
    this.emit();
  }

  /**
   * Sends eligible pending items for this user one at a time, oldest first,
   * preserving order. Concurrent calls share the same drain.
   */
  drain(userId: string): Promise<void> {
    if (!this.draining) {
      this.draining = this.drainLoop(userId).finally(() => {
        this.draining = null;
      });
    }
    return this.draining;
  }

  /** Earliest time a pending item becomes eligible, or null when none wait. */
  async nextWakeAt(userId: string): Promise<number | null> {
    const { rows } = await this.deps.db.execute(
      "select min(next_attempt_at) as t from outbox where user_id = ? and status = 'pending'",
      [userId],
    );
    return rows[0]?.t == null ? null : Number(rows[0].t);
  }

  private async drainLoop(userId: string): Promise<void> {
    for (;;) {
      const { rows } = await this.deps.db.execute(
        `select * from outbox where user_id = ? and status = 'pending'
         order by created_at, id limit 1`,
        [userId],
      );
      // The oldest pending item gates the rest so writes reach the server in order.
      if (!rows[0] || Number(rows[0].next_attempt_at) > this.now()) {
        return;
      }
      const item = fromRow(rows[0]);
      const stop = await this.sendOne(item);
      if (stop) {
        return;
      }
    }
  }

  /** Returns true when draining should stop (transient failure: wait for backoff). */
  private async sendOne(item: OutboxItem): Promise<boolean> {
    try {
      await this.deps.send(
        { operation: item.operation, payload: item.payload } as OutboxCommand,
        item.idempotency_key,
      );
    } catch (e) {
      const err = toAppError(e);
      const attempts = item.attempt_count + 1;
      if (err.permanent) {
        await this.deps.db.execute(
          `update outbox set status = 'failed', attempt_count = ?, last_error = ?, last_error_code = ?
           where id = ?`,
          [attempts, err.userMessage, err.code, item.id],
        );
        this.emit();
        return false; // later items may still succeed
      }
      await this.deps.db.execute(
        `update outbox set attempt_count = ?, next_attempt_at = ?, last_error = ?, last_error_code = ?
         where id = ?`,
        [attempts, this.now() + backoffDelay(attempts, this.random), err.userMessage, err.code, item.id],
      );
      this.emit();
      return true;
    }
    await this.deps.db.execute('delete from outbox where id = ?', [item.id]);
    this.deps.onSynced?.(item);
    this.emit();
    return false;
  }
}
