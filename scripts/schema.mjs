/* Carica tutte le migrazioni di db/migrations, in ordine, in un SQLite in memoria
   con le chiavi esterne attive (come D1). Usato dalle prove dello schema. */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const T0 = '2026-12-09T00:00:00.000Z';

export function databaseVuoto() {
  const dir = new URL('../db/migrations/', import.meta.url);
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  return db;
}

/* Un utente con il suo spazio: il minimo per poter creare una persona seguita. */
export function conSpazio(db, { utente = 'u_prova', spazio = 's_prova' } = {}) {
  db.prepare('INSERT INTO utenti(id,email,creato) VALUES (?,?,?)').run(utente, utente + '@esempio.it', T0);
  db.prepare('INSERT INTO spazi(id,nome,creato,creato_da) VALUES (?,?,?,?)').run(spazio, 'Famiglia di prova', T0, utente);
  db.prepare("INSERT INTO membri(spazio_id,utente_id,ruolo,aggiunto) VALUES (?,?,'titolare',?)").run(spazio, utente, T0);
  return { utente, spazio };
}
