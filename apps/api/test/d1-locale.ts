/*
 * Un D1 per i test, sopra SQLite di Node, con le migrazioni vere e le chiavi
 * esterne attive. Implementa solo la parte di interfaccia che l'API usa:
 * prepare/bind/first/all/run e batch (in transazione, come D1).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Valore = SQLInputValue;

class Istruzione {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    readonly valori: Valore[] = [],
  ) {}
  bind(...valori: unknown[]): Istruzione {
    return new Istruzione(this.db, this.sql, valori.map((v) => (v === undefined ? null : (v as Valore))));
  }
  async first<T>(colonna?: string): Promise<T | null> {
    const r = this.db.prepare(this.sql).get(...this.valori) as Record<string, unknown> | undefined;
    if (!r) return null;
    return (colonna ? r[colonna] : { ...r }) as T;
  }
  async all<T>(): Promise<{ results: T[]; success: true; meta: object }> {
    const r = this.db.prepare(this.sql).all(...this.valori) as T[];
    return { results: r.map((x) => ({ ...(x as object) }) as T), success: true, meta: {} };
  }
  async run(): Promise<{ success: true; meta: { changes: number } }> {
    return { success: true, meta: { changes: this.esegui() } };
  }
  esegui(): number {
    return Number(this.db.prepare(this.sql).run(...this.valori).changes);
  }
}

export function d1Locale(cartella?: string): { d1: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const dir = cartella ? new URL('file://' + cartella.replace(/\/?$/, '/')) : new URL('../../../db/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  const d1 = {
    prepare: (sql: string) => new Istruzione(sqlite, sql),
    batch: async (istruzioni: Istruzione[]) => {
      sqlite.exec('BEGIN');
      try {
        // come D1: le letture dentro un batch restituiscono le righe
        const esiti = istruzioni.map((i) =>
          /^\s*(SELECT|WITH)\b/i.test(i.sql)
            ? { success: true, results: sqlite.prepare(i.sql).all(...i.valori).map((r) => ({ ...r })), meta: {} }
            : { success: true, results: [], meta: { changes: i.esegui() } });
        sqlite.exec('COMMIT');
        return esiti;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database;
  return { d1, sqlite };
}
