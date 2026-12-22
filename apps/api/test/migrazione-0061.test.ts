/* La migrazione 0061 sui dati che ci sono già: chi rappresenta, le passkey, l'email della persona, le richieste doppie. */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const dir = new URL('../../../db/migrations/', import.meta.url);
const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const applica = (db: DatabaseSync, f: string) => db.exec(readFileSync(new URL(f, dir), 'utf8'));

describe('la migrazione 0061 su dati di prima', () => {
  it('rappresenta chi ha creato la scheda dichiarandolo, se è ancora delegato; nessuna scheda resta senza nessuno', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    for (const f of file.filter((x) => x < '0058')) applica(db, f);
    const T = (g: string) => `'2026-11-${g}T00:00:00Z'`;
    db.exec(`INSERT INTO utenti (id, email, creato) VALUES ('mamma','m@x.it',${T('01')}),('zio','z@x.it',${T('01')}),('ex','e@x.it',${T('01')});
      INSERT INTO spazi (id, nome, creato, creato_da) VALUES ('s1','A',${T('01')},'mamma'),('s2','B',${T('01')},'ex');
      INSERT INTO membri (spazio_id, utente_id, ruolo, aggiunto, titolare_dal) VALUES ('s1','mamma','titolare',${T('01')},${T('01')}),('s1','zio','titolare',${T('02')},${T('02')}),('s2','zio','titolare',${T('02')},${T('02')});
      INSERT INTO persone (id, spazio_id, nome, nato, base_giuridica, creato, modificato) VALUES ('leo','s1','Leo','2015-03-01','rappresentante_legale',${T('01')},${T('01')}),('ada','s2','Ada','1940-03-01','rappresentante_legale',${T('01')},${T('01')});
      INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note) VALUES
        ('k1','mamma','s1','leo','rappresentanza','v',${T('01')},'app','responsabilità genitoriale'),('k3','ex','s2','ada','rappresentanza','v',${T('01')},'app','Decreto n. 12');
      INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note, prova, firmatario, destinatario_hmac) VALUES
        ('k2','zio','s1','leo','rappresentanza','v',${T('05')},'app','','otp_email','rappresentante','prima'),('k4','zio','s1','leo','rappresentanza','v',${T('09')},'app','','otp_email','rappresentante','dopo');
      UPDATE persone SET consenso_id = CASE id WHEN 'leo' THEN 'k4' ELSE 'k3' END;
      INSERT INTO passkey (id, utente_id, chiave_pubblica, nome, creata) VALUES ('pk','mamma','x','iPhone',${T('03')});
      INSERT INTO richieste_accesso (id, persona_id, utente_id, creato) VALUES ('r1','leo','ex',${T('03')}),('r2','leo','ex',${T('04')});`);
    for (const f of file.filter((x) => x >= '0058' && x < '0061')) applica(db, f);
    const inCarica = () => db.prepare("SELECT persona_id AS p, utente_id AS u, tipo FROM rappresentanti WHERE tolto IS NULL ORDER BY 1, 2").all();
    applica(db, file.find((x) => x.startsWith('0061'))!);
    const dopo = inCarica() as { p: string; u: string; tipo: string }[];
    expect(dopo.filter((x) => x.p === 'leo')).toEqual([{ p: 'leo', u: 'mamma', tipo: 'genitore' }]);
    expect(dopo.filter((x) => x.p === 'ada')).toHaveLength(1);   // il creatore non c'è più: non si toglie l'unico
    expect(db.prepare('SELECT conferma_dal = creata AS ok FROM passkey').get()).toEqual({ ok: 1 });
    expect(db.prepare("SELECT id, identita FROM consensi WHERE prova = 'otp_email' ORDER BY id").all()).toEqual([{ id: 'k2', identita: 1 }, { id: 'k4', identita: 0 }]);
    expect(db.prepare('SELECT id FROM richieste_accesso').all()).toEqual([{ id: 'r2' }]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
