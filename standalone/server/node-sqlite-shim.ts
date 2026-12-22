// Node adapter: exposes the bun:sqlite surface that drizzle-orm/bun-sqlite
// and server/index-node.ts use (exec, prepare, query, transaction),
// backed by node:sqlite (Node >= 22.5). Lets the same 69 actions run in
// Termux on Android, where Bun is unavailable.
// @ts-ignore node:sqlite types may be absent in @types/node here
import { DatabaseSync } from "node:sqlite";

function norm(params: unknown[]): unknown[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    if (p instanceof Uint8Array && !(p instanceof Buffer)) return Buffer.from(p);
    return p;
  });
}

class Statement {
  constructor(private stmt: any) {}
  run(...params: unknown[]) {
    const r = this.stmt.run(...norm(params));
    return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
  }
  all(...params: unknown[]) {
    return this.stmt.all(...norm(params));
  }
  get(...params: unknown[]) {
    return this.stmt.get(...norm(params));
  }
  values(...params: unknown[]) {
    this.stmt.setReturnArrays(true);
    try {
      return this.stmt.all(...norm(params));
    } finally {
      this.stmt.setReturnArrays(false);
    }
  }
}

export class Database {
  private db: any;
  constructor(path?: string) {
    this.db = new DatabaseSync(path ?? ":memory:");
  }
  exec(sql: string) {
    this.db.exec(sql);
  }
  prepare(sql: string) {
    return new Statement(this.db.prepare(sql));
  }
  query(sql: string) {
    return this.prepare(sql);
  }
  transaction(fn: (...args: unknown[]) => unknown) {
    const db = this.db;
    const run = (behavior: string) => (...args: unknown[]) => {
      db.exec(`BEGIN ${behavior}`);
      try {
        const result = fn(...args);
        db.exec("COMMIT");
        return result;
      } catch (e) {
        try { db.exec("ROLLBACK"); } catch {}
        throw e;
      }
    };
    const tx: any = run("DEFERRED");
    tx.deferred = run("DEFERRED");
    tx.immediate = run("IMMEDIATE");
    tx.exclusive = run("EXCLUSIVE");
    return tx;
  }
  close() {
    this.db.close();
  }
}
