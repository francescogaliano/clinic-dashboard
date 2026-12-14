/*
 * Conservazione automatica (doc 19, blocco 5) e registro sigillato. Gira nel lavoro programmato, a lotti.
 *
 * | Cosa                 | Regola                                                                 |
 * | codici_accesso       | cancellati 30 giorni dopo la creazione                                 |
 * | consenso_codici      | cancellati 30 giorni dopo la scadenza                                  |
 * | sfide_passkey        | cancellate dopo la scadenza                                            |
 * | sessioni             | cancellate 30 giorni dopo la scadenza (anche se revocate prima)        |
 * | inviti               | scaduti o revocati: cancellati dopo 90 giorni                          |
 * | registro_accessi     | righe più vecchie di 24 mesi cancellate (i sigilli restano)           |
 * | account inattivi     | 24 mesi senza accesso: email di avviso; 60 giorni dopo, cancellazione |
 * | consensi             | 10 anni dopo la revoca, cancellati (solo righe di prova)              |
 *
 * Il registro si sigilla un giorno (UTC) alla volta, dal primo non sigillato fino a ieri: SHA-256 delle righe in
 * ordine (quando, id) più l'impronta del giorno prima. `verificaRegistro` ricalcola e dice dove non torna.
 */
import type { Env } from './env';
import { sha256 } from './cripto';
import { inviaEmail } from './email';
import { eseguiCancellaAccount } from './cancellazioni';

const GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const LOTTO = 500;
/** cancella a lotti (SQLite non ha DELETE … LIMIT di serie) */
const via = (db: D1Database, t: string, dove: string, ...v: unknown[]) =>
  db.prepare(`DELETE FROM ${t} WHERE rowid IN (SELECT rowid FROM ${t} WHERE ${dove} LIMIT ${LOTTO})`).bind(...v);

export async function pulizia(env: Env, ora = Date.now()) {
  const db = env.DB;
  const r = await db.batch([
    via(db, 'codici_accesso', 'creato < ?', iso(ora - 30 * GIORNO)),
    via(db, 'consenso_codici', 'scade < ?', iso(ora - 30 * GIORNO)),
    via(db, 'sfide_passkey', 'scade < ?', iso(ora)),
    via(db, 'sessioni', 'scade < ?', iso(ora - 30 * GIORNO)),
    via(db, 'inviti', '(accettato IS NULL AND scade < ?1) OR (revocato IS NOT NULL AND revocato < ?1)', iso(ora - 90 * GIORNO)),
    via(db, 'registro_accessi', 'quando < ?', iso(ora - 730 * GIORNO).slice(0, 10)),   // a giorni interi: i sigilli dei giorni rimasti tornano
    via(db, 'consensi', 'revocato IS NOT NULL AND revocato < ?', iso(ora - 3650 * GIORNO)),
  ]);
  const nomi = ['codici', 'codici_consenso', 'sfide', 'sessioni', 'inviti', 'registro', 'consensi'];
  return Object.fromEntries(nomi.map((n, i) => [n, r[i]!.meta.changes]).filter(([, n]) => n));
}

/** Account fermi: 24 mesi → avviso; 60 giorni dopo l'avviso, senza un nuovo accesso → cancellazione (come il blocco 2). */
export async function inattivi(env: Env, ora = Date.now(), max = 5) {
  const db = env.DB;
  const soglia = iso(ora - 730 * GIORNO);
  const daAvvisare = (await db.prepare(`SELECT id, email FROM utenti WHERE stato = 'attivo' AND avvisato_inattivo IS NULL
    AND COALESCE(ultimo_accesso, creato) < ? LIMIT ?`).bind(soglia, max).all<{ id: string; email: string }>()).results;
  for (const u of daAvvisare) {
    if (env.RESEND_API_KEY) {
      try {
        await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a: u.email, oggetto: 'Il tuo account Quadro Clinico è fermo da due anni',
          testo: 'Non entri in Quadro Clinico da due anni. Se non entri entro 60 giorni, il tuo account viene cancellato, con le famiglie di cui sei l’unico responsabile.\n\n' +
            'Per tenerlo basta entrare una volta. Se vuoi, prima puoi scaricare i tuoi dati da «Privacy e consensi».\n' }, env.RISPONDI_A_EMAIL);
      } catch { continue; }   // senza avviso non si cancella: riprova al giro dopo
    }
    await db.prepare('UPDATE utenti SET avvisato_inattivo = ? WHERE id = ?').bind(iso(ora), u.id).run();
  }
  /* rientrato dopo l'avviso: l'avviso si dimentica */
  await db.prepare('UPDATE utenti SET avvisato_inattivo = NULL WHERE avvisato_inattivo IS NOT NULL AND ultimo_accesso > avvisato_inattivo').run();
  const daCancellare = (await db.prepare(`SELECT id FROM utenti WHERE stato = 'attivo' AND avvisato_inattivo < ? AND COALESCE(ultimo_accesso, creato) < avvisato_inattivo LIMIT ?`)
    .bind(iso(ora - 60 * GIORNO), max).all<{ id: string }>()).results;
  for (const u of daCancellare) await eseguiCancellaAccount(env, u.id);
  return { avvisati: daAvvisare.length, cancellati: daCancellare.length };
}

/** Le righe di un giorno (UTC) come testo canonico, nell'ordine fisso. */
async function impronta(db: D1Database, giorno: string, precedente: string) {
  const r = (await db.prepare(`SELECT id, quando, COALESCE(utente_id, '') AS u, COALESCE(spazio_id, '') AS s, COALESCE(persona_id, '') AS p, azione, risorsa, esito, dettaglio
    FROM registro_accessi WHERE quando >= ? AND quando < ? ORDER BY quando, id`).bind(`${giorno}T00:00:00`, `${giorno}T99`).all<Record<string, string>>()).results;
  const testo = precedente + '\n' + r.map((x) => [x.id, x.quando, x.u, x.s, x.p, x.azione, x.risorsa, x.esito, x.dettaglio].join('\t')).join('\n');
  return { righe: r.length, impronta: await sha256(testo) };
}

/** Sigilla i giorni finiti non ancora sigillati (fino a ieri, UTC), al massimo `max` per giro. */
export async function sigilla(env: Env, ora = Date.now(), max = 10) {
  const db = env.DB;
  const ultimo = await db.prepare('SELECT giorno, impronta FROM registro_sigilli ORDER BY giorno DESC LIMIT 1').first<{ giorno: string; impronta: string }>();
  const ieri = iso(ora - GIORNO).slice(0, 10);
  let giorno: string;
  if (ultimo) giorno = iso(Date.parse(`${ultimo.giorno}T00:00:00Z`) + GIORNO).slice(0, 10);
  else {
    const primo = await db.prepare('SELECT MIN(quando) AS q FROM registro_accessi').first<{ q: string | null }>();
    if (!primo?.q) return 0;
    giorno = primo.q.slice(0, 10);
  }
  let precedente = ultimo?.impronta ?? '';
  let n = 0;
  while (giorno <= ieri && n < max) {
    const x = await impronta(db, giorno, precedente);
    await db.prepare('INSERT INTO registro_sigilli (giorno, righe, impronta, precedente, sigillato) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(giorno, x.righe, x.impronta, precedente, iso(ora)).run();
    precedente = x.impronta;
    giorno = iso(Date.parse(`${giorno}T00:00:00Z`) + GIORNO).slice(0, 10);
    n++;
  }
  return n;
}

/** Ricalcola i sigilli dei giorni ancora nel registro: ritorna i giorni che non tornano (vuoto = tutto integro). */
export async function verificaRegistro(env: Env, dal = '0000') {
  const db = env.DB;
  const minimo = (await db.prepare('SELECT MIN(quando) AS q FROM registro_accessi').first<{ q: string | null }>())?.q?.slice(0, 10) ?? '9999';
  const s = (await db.prepare('SELECT giorno, righe, impronta, precedente FROM registro_sigilli WHERE giorno >= ? ORDER BY giorno').bind(dal > minimo ? dal : minimo)
    .all<{ giorno: string; righe: number; impronta: string; precedente: string }>()).results;
  const male: string[] = [];
  let prima: string | null = null;
  for (const x of s) {
    if (prima !== null && x.precedente !== prima) male.push(x.giorno);
    const y = await impronta(db, x.giorno, x.precedente);
    if (y.impronta !== x.impronta) male.push(x.giorno);
    prima = x.impronta;
  }
  return { giorni: s.length, non_tornano: [...new Set(male)] };
}
