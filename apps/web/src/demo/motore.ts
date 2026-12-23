/*
 * Il motore della demo: si scarica solo toccando «Guarda prima la demo». Fa girare la stessa API dell'app (quadro-demo-api) sopra
 * SQLite, tutto nella memoria di questo browser. Una copia resta in IndexedDB, così ricaricando si ritrova quello che si è scritto.
 */
import sqlite3InitModule, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm';
import { preparaDemo, rispondiDemo } from 'quadro-demo-api';
import { contaAperta } from './conta';
import { leggi, scrivi, type Salvata } from './deposito';

type Riga = Record<string, SqlValue>;

/** La parte di D1 che l'API usa (la stessa di apps/api/test/d1-locale.ts), sopra SQLite nel browser. */
class Istruzione {
  constructor(private readonly db: Database, readonly sql: string, readonly valori: SqlValue[] = []) {}
  bind(...v: unknown[]) { return new Istruzione(this.db, this.sql, v.map((x) => (x === undefined ? null : (x as SqlValue)))); }
  righe(): Riga[] { return this.db.exec({ sql: this.sql, ...(this.valori.length ? { bind: this.valori } : {}), returnValue: 'resultRows', rowMode: 'object' }) as Riga[]; }
  async first(colonna?: string) { const r = this.righe()[0]; return r ? (colonna ? r[colonna] : r) : null; }
  async all() { return { results: this.righe(), success: true, meta: {} }; }
  async run() { return this.esito(); }
  esito() {
    const prima = Number(this.db.changes(true)), results = this.righe();
    return { success: true, results, meta: { changes: Number(this.db.changes(true)) === prima ? 0 : Number(this.db.changes()) } };
  }
}
const comeD1 = (db: Database) => ({
  prepare: (sql: string) => new Istruzione(db, sql),
  batch: async (lista: Istruzione[]) => {
    db.exec('BEGIN');
    try { const e = lista.map((i) => i.esito()); db.exec('COMMIT'); return e; } catch (x) { db.exec('ROLLBACK'); throw x; }
  },
});

export type Motore = { rispondi: (r: Request) => Promise<Response>; salva: () => Promise<void> };

export async function avvia(): Promise<Motore> {
  const prima = await leggi();
  const [sq, vuoto] = await Promise.all([sqlite3InitModule(), prima ? null : fetch('/demo-base/base.db').then((r) => { if (!r.ok) throw new Error('La demo non si è caricata: riprova'); return r.arrayBuffer(); })]);
  const byte = prima?.byte ?? new Uint8Array(vuoto!);
  const db = new sq.oo1.DB(), p = sq.wasm.allocFromTypedArray(byte);
  db.checkRc(sq.capi.sqlite3_deserialize(db.pointer!, 'main', p, byte.byteLength, byte.byteLength, sq.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sq.capi.SQLITE_DESERIALIZE_RESIZEABLE));
  db.exec('PRAGMA foreign_keys = ON;');
  const d1 = comeD1(db);
  const chi: Pick<Salvata, 'gettone' | 'creata'> = prima ?? { gettone: await preparaDemo(d1), creata: Date.now() };
  const salva = () => scrivi({ ...chi, byte: sq.capi.sqlite3_js_db_export(db.pointer!) });
  if (!prima) { await salva(); void contaAperta(); }
  return { rispondi: (r) => rispondiDemo(d1, chi.gettone, r), salva };
}
