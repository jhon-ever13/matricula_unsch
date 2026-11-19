import { DatabaseSync } from 'node:sqlite';
import type { D1Database, D1PreparedStatement, D1Result, SqlParam } from './d1-types.ts';

class SqlitePreparedStatement implements D1PreparedStatement {
  private db: DatabaseSync;
  private query: string;
  private params: SqlParam[];

  constructor(db: DatabaseSync, query: string, params: SqlParam[] = []) {
    this.db = db;
    this.query = query;
    this.params = params;
  }

  bind(...values: SqlParam[]): D1PreparedStatement {
    return new SqlitePreparedStatement(this.db, this.query, values);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.query);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] as T | undefined) ?? null;
    }
    return { ...row } as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.query);
    const rows = stmt.all(...this.params) as Record<string, unknown>[];
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
      meta: { changes: 0, last_row_id: 0 },
    };
  }

  async run(): Promise<D1Result<Record<string, unknown>>> {
    const stmt = this.db.prepare(this.query);
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }

  executeSync(): D1Result<Record<string, unknown>> {
    const trimmed = this.query.trim().toUpperCase();
    const stmt = this.db.prepare(this.query);
    if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.startsWith('PRAGMA')) {
      const rows = stmt.all(...this.params) as Record<string, unknown>[];
      return {
        results: rows.map((r) => ({ ...r })),
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }
}

export class D1SqliteAdapter implements D1Database {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  prepare(query: string): D1PreparedStatement {
    return new SqlitePreparedStatement(this.db, query);
  }

  async batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const stmt of statements) {
        if (stmt instanceof SqlitePreparedStatement) {
          results.push(stmt.executeSync() as D1Result<T>);
        } else {
          results.push((await stmt.run()) as D1Result<T>);
        }
      }
      this.db.exec('COMMIT;');
      return results;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignorar si la transacción ya fue cerrada por SQLite
      }
      throw error;
    }
  }

  async exec(query: string): Promise<void> {
    this.db.exec(query);
  }

  close(): void {
    this.db.close();
  }
}
