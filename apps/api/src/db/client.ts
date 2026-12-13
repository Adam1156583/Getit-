import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { Database as SqlJsDatabase, SqlValue } from 'sql.js';
import { SCHEMA_SQL } from './schema';

export type BindParam = SqlValue;

export class DbClient {
  private db: SqlJsDatabase;
  private filePath: string | null;
  private inTransaction = false;

  constructor(db: SqlJsDatabase, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
  }

  static async create(filePath?: string): Promise<DbClient> {
    const SQL = await initSqlJs();
    const resolved = filePath === ':memory:' ? null : filePath ?? path.resolve(process.cwd(), 'data/getit.db');

    let db: SqlJsDatabase;
    if (resolved && fs.existsSync(resolved)) {
      const buffer = fs.readFileSync(resolved);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }

    const client = new DbClient(db, resolved);
    client.exec(SCHEMA_SQL);
    client.ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'user'");
    client.ensureColumn('users', 'last_freeze_date', 'TEXT');
    client.ensureColumn('users', 'freezes_used_this_month', 'INTEGER NOT NULL DEFAULT 0');
    client.ensureColumn('users', 'freezes_month', 'TEXT');
    client.ensureColumn('daily_habit_logs', 'max_steps_credited', 'INTEGER NOT NULL DEFAULT 0');
    return client;
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.query<{ name: string }>(`PRAGMA table_info(${table})`);
    if (!cols.some((c) => c.name === column)) {
      this.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  exec(sql: string): void {
    this.db.run(sql);
    if (!this.inTransaction) {
      this.persist();
    }
  }

  query<T = Record<string, unknown>>(sql: string, params: BindParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, unknown>>(sql: string, params: BindParam[] = []): T | undefined {
    const rows = this.query<T>(sql, params);
    return rows[0];
  }

  run(sql: string, params: BindParam[] = []): { changes: number } {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      stmt.step();
    } finally {
      stmt.free();
    }
    const changes = this.db.getRowsModified();
    if (!this.inTransaction) {
      this.persist();
    }
    return { changes };
  }

  transaction<T>(fn: () => T): T {
    this.inTransaction = true;
    this.db.run('BEGIN TRANSACTION');
    let result!: T;
    try {
      result = fn();
      this.db.run('COMMIT');
    } catch (err) {
      try {
        this.db.run('ROLLBACK');
      } catch {
        // SQLite may have already rolled back on statement error
      }
      throw err;
    } finally {
      this.inTransaction = false;
    }
    this.persist();
    return result;
  }

  persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    fs.writeFileSync(this.filePath, Buffer.from(data));
  }

  close(): void {
    this.persist();
    this.db.close();
  }
}
