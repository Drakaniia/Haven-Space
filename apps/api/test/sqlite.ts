import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

export class Database extends DatabaseSync {
  run(sql: string, params?: SQLInputValue[] | Record<string, SQLInputValue>): void {
    const stmt = this.prepare(sql);
    if (Array.isArray(params)) {
      stmt.run(...params);
    } else if (params) {
      stmt.run(params);
    } else {
      stmt.run();
    }
  }

  query(sql: string): StatementSync {
    return this.prepare(sql);
  }

  transaction<T extends (...args: never[]) => unknown>(fn: T): T {
    return ((...args: Parameters<T>) => {
      this.exec('BEGIN');
      try {
        const result = fn(...args);
        this.exec('COMMIT');
        return result;
      } catch (error) {
        this.exec('ROLLBACK');
        throw error;
      }
    }) as T;
  }
}
