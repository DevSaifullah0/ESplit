import { open } from '@op-engineering/op-sqlite';
import { migrateLocal, SqlDb, SqlValue } from './sql';

let instance: Promise<SqlDb> | null = null;

/** The app's single SQLite database (cache, outbox, auth session). */
export function getLocalDb(): Promise<SqlDb> {
  if (!instance) {
    instance = (async () => {
      const raw = open({ name: 'esplit.sqlite' });
      const db: SqlDb = {
        execute: async (sql: string, params?: SqlValue[]) => {
          const r = await raw.execute(sql, params);
          return { rows: r.rows };
        },
        transaction: fn =>
          raw.transaction(async tx =>
            fn({
              execute: async (sql: string, params?: SqlValue[]) => {
                const r = await tx.execute(sql, params);
                return { rows: r.rows };
              },
            }),
          ),
      };
      await migrateLocal(db);
      return db;
    })();
  }
  return instance;
}
